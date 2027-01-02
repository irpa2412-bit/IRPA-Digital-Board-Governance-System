// CI rerun after manual-only meeting verification regression correction.
// CI coverage refresh for the ED identity-profile quota repair.
import { createLocalJWKSet, jwtVerify } from "jose";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { assertFeatureModuleCollectionAccess, createRestrictedFeatureModuleContext, dispatchFeatureModule } from "./featureModuleDispatcher.mjs";
import { runKcbPaymentReminderSchedule } from "./kcbBankTransfer.mjs";
import { stampPdf as stampCashReceiptPdf, sha256 as hashCashReceiptBytes } from "./stampCore.mjs";
import {IRPA_DOCUMENT_TYPES} from "../../src/documents/irpaDocumentTypes.mjs";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
async function renderIrpaVerificationPdf(report) {
  const pdf=await PDFDocument.create();
  const regular=await pdf.embedFont(StandardFonts.Helvetica);
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const pageSize=[595.28,841.89];
  let page=pdf.addPage(pageSize),y=790;
  const ink=rgb(0.12,0.18,0.16),muted=rgb(0.32,0.38,0.35);
  const addPage=()=>{page=pdf.addPage(pageSize);y=790;};
  const write=(value,{font=regular,size=10,color=ink,indent=0,gap=5}={})=>{
    const text=String(value??"").replace(/[\r\n]+/g," ").trim();
    if(!text)return;
    const maxWidth=pageSize[0]-90-indent,words=text.split(/\s+/),lines=[];
    let line="";
    for(const word of words){
      const candidate=line?line+" "+word:word;
      if(line&&font.widthOfTextAtSize(candidate,size)>maxWidth){lines.push(line);line=word;}else line=candidate;
    }
    if(line)lines.push(line);
    for(const part of lines){if(y<55)addPage();page.drawText(part,{x:45+indent,y,size,font,color});y-=size+4;}
    y-=gap;
  };
  const label=value=>String(value||"").replace(/([a-z0-9])([A-Z])/g,"$1 $2").replace(/[_-]+/g," ").replace(/\b\w/g,c=>c.toUpperCase());
  const valueText=value=>Array.isArray(value)?value.map(item=>typeof item==="object"?JSON.stringify(item):String(item)).join("; "):typeof value==="object"&&value!==null?JSON.stringify(value):String(value);
  page.drawText("IMPROVEMENT OF RANGELAND IN PASTORAL AREAS (IRPA)",{x:45,y,size:11,font:bold,color:ink});
  y-=28;
  write("QR DOCUMENT VERIFICATION REPORT",{font:bold,size:17,gap:10});
  write(report.documentTypeLabel||"IRPA document",{font:bold,size:13});
  write("Reference: "+(report.reference||"Not available"),{font:bold,size:11});
  write("Authenticity: "+(report.authenticityStatus||"NOT VERIFIED"),{font:bold,size:11});
  write("Issuance: "+(report.valid===true?"ISSUED AND VALID":(report.authenticityStatus==="VOID"?"VOID":"NOT VERIFIED")),{size:10});
  if(report.issuedAt)write("Issue date: "+report.issuedAt,{size:10});
  y-=5;
  write("APPROVAL",{font:bold,size:12,gap:5});
  const approval=report.approvalDetails||{status:report.status||"NOT RECORDED"};
  write("Approval status: "+(approval.status||"NOT RECORDED"),{font:bold,size:10});
  if(approval.approvedBy)write("Approved by: "+approval.approvedBy,{size:10});
  if(approval.approvedAt)write("Approval date: "+approval.approvedAt,{size:10});
  y-=5;
  write("DETAILS RECORDED ON THE DOCUMENT",{font:bold,size:12,gap:5});
  const details=report.documentDetails&&typeof report.documentDetails==="object"?report.documentDetails:{};
  for(const [key,value] of Object.entries(details)){
    if(value===null||value===undefined||value==="")continue;
    write(label(key)+": "+valueText(value),{size:10,indent:8,gap:3});
  }
  if(!Object.keys(details).length)write("No additional document fields were available in the issued record.",{size:10});
  y-=6;
  write("HOW TO READ THIS REPORT",{font:bold,size:12,gap:5});
  write("This report summarises only information recorded on the IRPA-issued document. Authenticity confirms whether the QR reference matches a valid issued record. Approval is shown separately and reflects the approval information recorded for that document.",{size:9,color:muted});
  write("An approved expense or travel authorisation is not proof that money has been paid. Payment or settlement must be confirmed separately from the appropriate financial records.",{size:9,color:muted});
  write("Generated from the IRPA public QR verification service. This report does not add details that are absent from the issued document record.",{size:8,color:muted,gap:0});
  pdf.setTitle("IRPA QR Verification - "+String(report.reference||"Unverified"));
  pdf.setAuthor("Improvement of Rangeland in Pastoral Areas (IRPA)");
  return pdf.save();
}
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_CONTENT_TYPES = new Set([
  "application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint","application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text","application/vnd.oasis.opendocument.spreadsheet","application/vnd.oasis.opendocument.presentation",
  "application/rtf","text/plain","text/csv","text/tab-separated-values","text/markdown","text/html","application/xhtml+xml",
  "application/epub+zip","application/json","application/xml","text/xml","image/png","image/jpeg","image/webp","image/svg+xml",
  "image/gif","image/bmp","image/tiff","image/avif","application/zip","video/mp4","video/webm","video/quicktime","video/x-msvideo","video/x-matroska","audio/mpeg","audio/wav","audio/x-wav","audio/webm","audio/mp4","audio/x-m4a","audio/aac","audio/ogg","audio/flac"
]);
const OAUTH_STATE_TTL = 600;
async function getFirebaseJwks() {
  if (jwksCache && Date.now() - jwksFetchedAt < 60 * 60 * 1000) return jwksCache;
  const response = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
  if (!response.ok) throw new Error("Unable to retrieve Firebase signing keys.");
  const data = await response.json();
  if (!Array.isArray(data.keys) || data.keys.length === 0) throw new Error("Firebase signing keys were not returned.");
  jwksCache = Object.fromEntries(data.keys.map(key => [key.kid, key]));
  jwksFetchedAt = Date.now();
  return jwksCache;
}
import { buildMailMimeMessage, escapeHtml as escapeMailHtml, normalizeRecipientEmail, recipientDomain, safeMailError, sendWithRetry, validateMailHeader } from "./mailDelivery.js";

import { classifySmtpReplyCategory } from "./invitationEmail.mjs";
import { sendInvitationEmail, sendEmailSigningInvitation, buildInvitationMessage, buildSmtpRecipientEnvelope, buildSignerInvitationSubject, buildSigningInvitationAuditMessage, validateRecipient, runEmailStage, isInvitationQueueActive, handleSendInvitationEmail, sendWithRetry as sendInvitationWithRetry } from "./invitationEmail.mjs";
import { authenticateSmtpPlain } from "./smtpAuth.mjs";
import { resolveSmtpConfiguration } from "./smtpConfig.mjs";

import { route as esignRoute } from "./router.mjs";
import { maskEmailForConfirmation, formatEmailLinkExpiryEAT } from "./emailSigning/index.mjs";
import { buildEsignContext, EsignRecordDurableObject } from "./esignContext.mjs";
import { verifyCanonicalSignatureEnvelope as verifyCanonicalSignatureEnvelopeRecord } from "./canonicalSignatureVerification.mjs";
import { isCurrentSigningAuthorityRecord } from "./signingAuthorityPolicy.mjs";
import { createGatewaySigningAuthorityVerifier } from "./signingAuthorityVerification.mjs";
import { assertActiveVerifiedFirebaseIdentity } from "./stampIdentityAuthorization.mjs";
import { normalizeGatewayAuthority, gatewayAuthorityCandidates, resolveGatewayAuthorityLabel } from "./signatureAuthority.mjs";
import { signatureDraftOwnershipAllowed, validateSignatureDraftRecipients } from "./signatureDraftPolicy.mjs";
import { runCleanup } from "./upload.mjs";
import { createDocumentLifecycleRouter } from "./documentLifecycle.mjs";
import { createSharedDocumentPathway } from "./sharedDocumentPathway.mjs";
import { documentPathwayFlags } from "./documentPathwayFlags.mjs";
import { resolveActivatedIdentity, isFirestoreCapacityFailure } from "./identityResolver.mjs";
import { canProvisionSignatureProfileFolder } from "./signatureProfileAuthorization.mjs";
import { canReadSignatureAsset, canReadFirestoreSignatureAsset, canUploadSignedDocument } from "./signatureAssetAuthorization.mjs";
import { filterSignatureEnvelopeForCaller } from "./signatureWorkflowVisibility.mjs";
import { officeDocumentAttributionEnabled, officeDocumentUploadEnabled, resolveOfficeProfileId, resolveDocumentOfficeAttribution, officeDocumentReadAllowed, officeDelegationScopeAllowsDocument, resolveOfficeConfidentialityLevel } from "./documentOfficeAttribution.mjs";

import { InvitationRedemptionError, redeemInvitationToken, confirmInvitationPasswordSetup, getInvitationSessionState } from "./invitationRedemption.mjs";
import { buildGoogleDriveAuthorizationParams } from "./googleDriveOAuth.mjs";
import { createCommunicationsSiteRouter } from "./communicationsSite.mjs";
import { communicationsRoutes } from "./communicationsRoutes.mjs";
import { createMetaOAuthRouter } from "./metaOAuth.mjs";
import { createMeetingPortalRouter } from "./meetingPortal.mjs";
import { createMeetingServicesRouter } from "./meetingServices.mjs";
import { createInductionMatchingRouter } from "./inductionMatching.mjs";
import { createInvitationRemovalRouter } from "./invitationRemoval.mjs";
import { createReleaseReadinessRoute } from "./releaseReadinessRoutes.mjs";
import { createEmergencyStorageDiscoveryRoute } from "./emergencyStorageDiscovery.mjs";
import { persistCompletedSignatureEnvelope as persistSignatureMirror, persistSignerProgressMirror } from "./signatureMirror.mjs";
import {
  getEnvelopeStatus as getGatewayEnvelopeStatus,
  previewEmailSigning as previewGatewayEmailSigning,
  openEmailSigning as openGatewayEmailSigning,
  getSigningPdf as getGatewaySigningPdf,
  getCompletedDocumentForOwner,
  resendInvitation as resendGatewayInvitation,
  resendAllUnsignedInvitations as resendAllGatewayUnsignedInvitations,
  updateSignerContact as updateGatewaySignerContact,
  createEnvelope as createGatewayEnvelope
} from "./signing.mjs";
import { evaluateActualDataAccessPolicy, ACTUAL_DATA_ATTESTATION } from "./actualDataAccessPolicy.mjs";
import { authorizeIdentityReconciliation, classifyRegisteredIdentityRecord, classifyStaffPaymentIdentity, summarizeIdentityReconciliation } from "./registeredIdentityReconciliation.mjs";
// UID reconciliation only links existing Firebase Authentication accounts to institutional register records. No Firebase accounts are created.
import { diagnoseControlledDocument } from "./controlledDocumentDiagnostics.mjs";
import { createLoginContextRoute } from "./loginContext.mjs";
import { createAccessAuthoritySessionRoute, readAccessAuthoritySession, requireSessionAuthority } from "./accessAuthoritySession.mjs";
import { createBootstrapPrimaryAdministratorRoute } from "./adminIdentity.mjs";
import { createPasswordRecoveryRouter } from "./passwordRecovery.mjs";
import { createSignatureRecoveryRouter } from "./signatureRecovery.mjs";
import { isEsignPath } from "./esignPathPolicy.mjs";
import { createAccountBackupRouter } from "./accountBackup.mjs";
import { createGisUnitRouter } from "./gisUnit.mjs";
import { createStorageReference, createFirestoreDocumentMeta, createR2StorageAdapter } from "./storageReference.mjs";
import { createCloudflareGovernanceStore } from "./cloudflareGovernanceStore.mjs";
import { createDocumentGovernanceRouter, assertGovernanceIssue, markGovernanceIssued } from "./documentGovernanceRouter.mjs";
import { createRequestAuthorisationRouter } from "./requestAuthorisationRouter.mjs";
import { createApproverAuthorisationRouter } from "./approverAuthorisationRoutes.mjs";
import { createFormTemplateAuthorisationRouter } from "./formTemplateAuthorisationRoutes.mjs";
import { createStaffFormWorkflowRouter, runStaffFormVerifiedCompletion } from "./staffFormWorkflowRouter.mjs";
import { createFinancialApprovalRouter } from "./financialApprovalRoutes.mjs";
import { createAuthorityChainGatewayRouter } from "./authorityChainGateway.mjs";
import { createAdministrativeAppointmentRouter } from "./administrativeAppointmentRouter.mjs";
import { createExternalFormsRouter, runExternalFormReminders } from "./externalForms/index.mjs";
import { ExternalFormDeliveryDurableObject } from "./externalForms/durableObject.mjs";
import { PaymentSheetProcessingDurableObject } from "./paymentSheetProcessor.mjs";
import { createPaymentSheetAuthoriserResolver, createPaymentSheetAuthoriserEmailResolver, createPaymentSheetAuthoriserUidResolver } from "./paymentSheetAuthorisation.mjs";
import { createPaymentSheetSelectedAuthorityVerifier, assertPaymentSheetAuthoriserMatchesSelectedAuthority } from "./paymentSheet.mjs";

async function resolvePaymentSeniorFinanceVerifier(env,user,preparerUid) {
  const uid=String(user?.uid||"").trim();
  const makerUid=String(preparerUid||"").trim();
  if(!uid||!makerUid||uid===makerUid)return false;
  const token=await getFirestoreAdminAccessToken(env);
  const [activeRows,employmentRows,registrationRows]=await Promise.all([
    getFirestoreDocumentsByField(env,"employees","status","Active",token,500),
    getFirestoreDocumentsByField(env,"employees","employmentStatus","Active",token,500),
    getFirestoreDocumentsByField(env,"employees","registrationStatus","Activated",token,500)
  ]);
  const unwrap=record=>firestoreDocumentToPlain(record)||{};
  const rows=[...new Map([...activeRows,...employmentRows,...registrationRows]
    .map(unwrap)
    .filter(row=>row.uid&&row.fixture!==true&&String(row.recordOrigin||"PRODUCTION").toUpperCase()!=="TRIAL"&&row.trialData!==true&&row.isTrial!==true)
    .map(row=>[String(row.uid),row])).values()];
  const normalise=value=>String(value||"").trim().toLowerCase().replace(/[^a-z0-9]/g,"");
  const financeTitles=new Set([
    "directorfinanceadministration","directorfinanceandadministration",
    "directoroffinanceadministration","directoroffinanceandadministration","dfa",
    "financemanager","seniorfinanceofficer","financecontroller","headfinance",
    "senioraccountant","accountant","financeofficer","financepersonnel"
  ]);
  const now=Date.now();
  const dateValue=value=>{
    const raw=String(value||"").trim();
    if(!raw)return NaN;
    return Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(raw)?raw+"T00:00:00.000Z":raw);
  };
  const endDateValue=value=>{
    const raw=String(value||"").trim();
    if(!raw)return NaN;
    return Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(raw)?raw+"T23:59:59.999Z":raw);
  };
  const candidates=rows.flatMap(row=>{
    const statusValues=[row.status,row.employmentStatus,row.registrationStatus].filter(Boolean).map(value=>String(value).trim().toLowerCase());
    const isActive=statusValues.some(value=>["active","activated","registered"].includes(value))&&!statusValues.some(value=>["inactive","suspended","former","terminated","archived"].includes(value));
    const appointments=row.currentAppointment&&typeof row.currentAppointment==="object"
      ? [row.currentAppointment] : Array.isArray(row.appointments)&&row.appointments.length ? row.appointments : [row];
    return appointments.flatMap(appointment=>{
      const title=String(appointment.title||appointment.position||appointment.designation||appointment.institutionalDesignation||row.institutionalDesignation||row.role||row.position||"");
      const start=dateValue(appointment.effectiveFrom||appointment.startDate||row.appointmentDate||row.appointmentStartDate||row.tenureStart||row.startDate);
      const end=endDateValue(appointment.effectiveTo||appointment.endDate||row.tenureEnd||row.appointmentEndDate||row.endDate);
      const current=appointment.current!==false&&row.appointmentCurrent!==false&&Number.isFinite(start)&&start<=now&&(!Number.isFinite(end)||end>=now);
      const roles=[title,row.institutionalDesignation,row.role,row.position,row.designation,row.jobTitle,...(Array.isArray(row.roles)?row.roles:[]),...(Array.isArray(row.assignedRoles)?row.assignedRoles:[]),...(Array.isArray(row.selectedRoles)?row.selectedRoles:[])].map(normalise);
      if(!isActive||!current||!roles.some(role=>financeTitles.has(role)))return [];
      const rankValue=row.seniorityRank??row.directorSeniorityRank??row.hierarchyRank??row.rank??row.adminProfile?.seniorityRank??appointment.seniorityRank??appointment.hierarchyRank??appointment.rank;
      const rank=Number(rankValue);
      if(!Number.isSafeInteger(rank)||rank<=0)return [{uid:String(row.uid),rank:null}];
      return [{uid:String(row.uid),rank}];
    });
  }).filter(candidate=>candidate.uid!==makerUid);
  if(!candidates.length||candidates.some(candidate=>candidate.rank===null))return false;
  const highestRank=Math.min(...candidates.map(candidate=>candidate.rank));
  return candidates.some(candidate=>candidate.uid===uid&&candidate.rank===highestRank);
}

async function resolvePaymentFinanceAuthorityForOffice(env,user,designatedOffice) {
      const claims={user_id:String(user?.uid||""),email:String(user?.email||"")};
      const identity=await resolveActivatedIdentity({env,claims,getFirestoreAdminAccessToken,getFirestoreDocument,getInstitutionalProfileForUser,getFirestoreDocumentsByEmail});
      const memberActive=identity?.memberActivated===true,employeeActive=identity?.employeeActive===true;
      if(!memberActive&&!employeeActive)return false;
      const unwrap=value=>{
        if(!value||typeof value!=="object")return value;
        if(Object.prototype.hasOwnProperty.call(value,"stringValue"))return value.stringValue;
        if(Object.prototype.hasOwnProperty.call(value,"booleanValue"))return value.booleanValue;
        if(Object.prototype.hasOwnProperty.call(value,"integerValue"))return Number(value.integerValue);
        if(Object.prototype.hasOwnProperty.call(value,"doubleValue"))return Number(value.doubleValue);
        if(Object.prototype.hasOwnProperty.call(value,"timestampValue"))return value.timestampValue;
        if(Object.prototype.hasOwnProperty.call(value,"nullValue"))return null;
        if(value.arrayValue)return (value.arrayValue.values||[]).map(unwrap);
        if(value.mapValue)return unwrapRecord({fields:value.mapValue.fields||{}});
        return value;
      };
      const unwrapRecord=record=>Object.fromEntries(Object.entries(record?.fields||record||{}).map(([key,value])=>[key,unwrap(value)]));
      const member=memberActive?unwrapRecord(identity.memberRecord)||{}:{},employee=employeeActive?unwrapRecord(identity.employeeRecord)||{}:{};
      const normalise=value=>String(value||"").trim().toLowerCase().replace(/[^a-z]/g,"");
      const expected=normalise(designatedOffice);
      if(!expected)return false;
      const assignedOffices=[member.office,member.department,member.departmentName,member.unit,member.unitName,employee.office,employee.department,employee.departmentName,employee.unit,employee.unitName].map(normalise).filter(Boolean);
      return assignedOffices.includes(expected);
    }

async function resolvePaymentSheetRequester(env,user) {
  const claims={user_id:String(user?.uid||""),email:String(user?.email||"")};
  const identity=await resolveActivatedIdentity({env,claims,getFirestoreAdminAccessToken,getFirestoreDocument,getInstitutionalProfileForUser,getFirestoreDocumentsByEmail});
  const employeeActive=identity?.employeeActive===true,memberActive=identity?.memberActivated===true;
  if(!employeeActive&&!memberActive)return {active:false,role:null,sourceCollection:null};
  const sourceCollection=employeeActive?"employees":"members";
  const profile=firestoreDocumentToPlain(employeeActive?identity.employeeRecord:identity.memberRecord)||{};
  const candidates=gatewayAuthorityCandidates(profile);
  const itSpecialistRole=candidates.find(role=>normalizeGatewayAuthority(role)==="it specialist");
  const selectedRole=itSpecialistRole||candidates[0]||(employeeActive?"Employee":"Member");
  const appointment=profile.currentAppointment&&typeof profile.currentAppointment==="object"
    ?profile.currentAppointment
    :Array.isArray(profile.appointments)
      ?profile.appointments.find(item=>item?.current===true)||profile.appointments.find(item=>String(item?.status||"").toLowerCase()==="active")||profile
      :profile;
  const displayName=String(profile.displayName||profile.fullName||profile.name||[profile.firstName,profile.middleName,profile.lastName].filter(Boolean).join(" ")||"").trim();
  const appointmentTitle=String(appointment.title||appointment.position||appointment.designation||appointment.institutionalDesignation||profile.jobTitle||profile.position||profile.boardPosition||selectedRole||"").trim();
  return {active:true,role:resolveGatewayAuthorityLabel(profile,selectedRole)||selectedRole,sourceCollection,displayName,appointmentTitle};
}

function getFirebaseProjectId(env) {
  const projectId = String(env?.FIREBASE_PROJECT_ID || "").trim();
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID must be configured for this environment.");
  return projectId;
}

function getDriveRootFolderName(env) {
  return String(env?.DRIVE_ROOT_FOLDER_NAME || (env?.IRPA_ENVIRONMENT === "staging" ? "IRPA Governance System - STAGING" : "IRPA Governance System")).trim();
}

function getAuthorizedDriveEmail(env) {
  const email = String(env?.AUTHORIZED_DRIVE_EMAIL || "").trim().toLowerCase();
  if (!email) throw new Error("AUTHORIZED_DRIVE_EMAIL must be configured for this environment.");
  return email;
}

let jwksCache = null;
let jwksFetchedAt = 0;

async function verifyCanonicalSignatureEnvelope(env,envelopeId){
  const ctx=buildEsignContext({env,verifyUser:async()=>null,sendInvitation:async()=>{},logger:console,driveHelpers:{getDriveAccessToken,driveFetch}});
  return verifyCanonicalSignatureEnvelopeRecord(ctx,envelopeId);
}

const approverAuthorisationRouter = createApproverAuthorisationRouter({authenticateFirebaseRequest,getFirestoreAdminAccessToken,getFirestoreDocumentsByField,firestoreDocumentToPlain,readAccessAuthoritySession,json,corsHeaders});
const formTemplateAuthorisationRouter = createFormTemplateAuthorisationRouter({authenticateFirebaseRequest,getFirestoreAdminAccessToken,getFirestoreDocumentsByField,firestoreDocumentToPlain,readAccessAuthoritySession,json,corsHeaders});
async function renderStaffApplicationSignaturePdf(request){
  const pdf=await PDFDocument.create();
  const regular=await pdf.embedFont(StandardFonts.Helvetica);
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  let page=pdf.addPage([595.28,841.89]);
  const ink=rgb(0.12,0.18,0.16);
  let y=790;
  const write=(value,{font=regular,size=9,indent=0,gap=5}={})=>{
    const raw=String(value??"").replace(/[\r\n]+/g," ").trim();
    if(!raw)return;
    const max=505-indent,words=raw.split(/\s+/),lines=[];let line="";
    for(const word of words){const candidate=line?line+" "+word:word;if(line&&font.widthOfTextAtSize(candidate,size)>max){lines.push(line);line=word;}else line=candidate;}
    if(line)lines.push(line);
    for(const part of lines){if(y<70){const next=pdf.addPage([595.28,841.89]);y=790;next.drawText("IRPA STAFF APPLICATION — CONTINUED",{x:45,y,size:10,font:bold,color:ink});y-=24;page=next;}page.drawText(part,{x:45+indent,y,size,font,color:ink});y-=size+4;}
    y-=gap;
  };
  page.drawText("IMPROVEMENT OF RANGELAND IN PASTORAL AREAS (IRPA)",{x:45,y,size:11,font:bold,color:ink});y-=30;
  write("STAFF APPLICATION — AUTHORISED INTERNAL SIGNATURE",{font:bold,size:15,gap:12});
  write("Request ID: "+request.id,{font:bold,size:10});
  write("Form: "+request.formType,{font:bold,size:10});
  write("Applicant: "+request.requesterName+" ("+request.requesterUid+")");
  write("Appointment: "+request.requesterAppointment);
  write("Submitted: "+request.createdAt);
  write("Authorising office: "+request.authorisingOffice);
  write("Final authorising officer: "+request.authorisingOfficerName);
  write("Application particulars",{font:bold,size:11,gap:5});
  for(const [key,value] of Object.entries(request.payload||{})){
    if(value===null||value===undefined||value==="")continue;
    write(key.replace(/([A-Z])/g," $1")+": "+(typeof value==="object"?JSON.stringify(value):String(value)),{indent:8});
  }
  if(request.paymentTransactionReference)write("Finance transaction reference: "+request.paymentTransactionReference);
  if(request.financeStatus)write("Finance status: "+request.financeStatus);
  write("Approval trail",{font:bold,size:11,gap:5});
  for(const event of request.audit||[])write([event.event,event.stageName,event.actorUid,event.at].filter(Boolean).join(" — "),{indent:8,size:8});
  const signaturePage=pdf.addPage([595.28,841.89]);
  signaturePage.drawText("FINAL INTERNAL AUTHORISATION",{x:45,y:790,size:15,font:bold,color:ink});
  signaturePage.drawText("Request: "+request.id,{x:45,y:755,size:10,font:regular,color:ink});
  signaturePage.drawText("Final authorising office: "+request.authorisingOffice,{x:45,y:730,size:10,font:regular,color:ink});
  signaturePage.drawText("Authorising officer: "+request.authorisingOfficerName,{x:45,y:705,size:10,font:regular,color:ink});
  signaturePage.drawText("Signature must be completed through the IRPA Signature Gateway.",{x:45,y:650,size:10,font:regular,color:ink});
  return{bytes:new Uint8Array(await pdf.save()),signaturePage:pdf.getPageCount()};
}
async function createStaffFormSignatureEnvelope({env,request,actorUid}){
  const token=await getFirestoreAdminAccessToken(env);
  const routeStages=(request.routeSnapshot?.stages||[]).filter(stage=>stage.mandatory!==false);
  const finalStage=routeStages.at(-1);
  const signerUid=String(finalStage?.authorisingOfficerUid||finalStage?.assigneeUid||request.authorisingOfficerUid||"").trim();
  if(!signerUid||signerUid===String(request.requesterUid||""))throw Object.assign(new Error("The final internal authorising officer is missing or is the requester."),{status:409,code:"STAFF_FINAL_SIGNER_INVALID"});
  const [signerRows,actorRows]=await Promise.all([
    getFirestoreDocumentsByField(env,"employees","uid",signerUid,token,5),
    getFirestoreDocumentsByField(env,"employees","uid",String(actorUid||""),token,5)
  ]);
  const signerProfile=(signerRows||[]).map(firestoreDocumentToPlain).find(profile=>String(profile?.uid||"")===signerUid);
  const actorProfile=request.actorProfile||(actorRows||[]).map(firestoreDocumentToPlain).find(profile=>String(profile?.uid||"")===String(actorUid||""));
  const signerEmail=String(signerProfile?.email||signerProfile?.emailAddress||"").trim().toLowerCase();
  const signerName=String(signerProfile?.fullName||signerProfile?.name||finalStage?.assigneeName||"").trim();
  const actorEmail=String(actorProfile?.email||actorProfile?.emailAddress||"").trim().toLowerCase();
  const actorName=String(actorProfile?.fullName||actorProfile?.name||"").trim();
  const active=["active","activated","registered"].includes(String(signerProfile?.status||signerProfile?.employmentStatus||signerProfile?.registrationStatus||"").toLowerCase());
  const actorActive=["active","activated","registered"].includes(String(actorProfile?.status||actorProfile?.employmentStatus||actorProfile?.registrationStatus||"").toLowerCase());
  if(!signerProfile||!active||!signerEmail||!signerName)throw Object.assign(new Error("The final authorising officer no longer has a current active Employee Register identity and verified delivery email."),{status:409,code:"STAFF_FINAL_SIGNER_PROFILE_UNVERIFIED"});
  if(!actorProfile||!actorActive||!actorEmail)throw Object.assign(new Error("The staff-form envelope creator no longer has a current active Employee Register identity and verified email."),{status:409,code:"STAFF_SIGNATURE_ACTOR_PROFILE_UNVERIFIED"});
  const externalReference="STAFFFORM-"+String(request.id).replace(/[^A-Za-z0-9_-]/g,"");
  const sourceDocumentId="STAFFSRC-"+String(request.id).replace(/[^A-Za-z0-9]/g,"").slice(0,20).toUpperCase();
  const rendered=await renderStaffApplicationSignaturePdf(request);
  const bytes=rendered.bytes;
  const digest=await hashCashReceiptBytes(bytes);
  const existingDraftRaw=await getFirestoreDocument(env,"signatureEnvelopes/"+externalReference,token);
  const existingDraft=existingDraftRaw?firestoreDocumentToPlain(existingDraftRaw):null;
  const recordOrigin=String(request.recordOrigin|| (env.IRPA_ENVIRONMENT==="production"?"PRODUCTION":"TRIAL")).toUpperCase();
  if(existingDraft&&(String(existingDraft.ownerUid||"")!==String(actorUid)||String(existingDraft.documentId||"")!==sourceDocumentId||String(existingDraft.recordOrigin||"").toUpperCase()!==recordOrigin))
    throw Object.assign(new Error("An existing staff signature reference belongs to a different source request or actor."),{status:409,code:"STAFF_SIGNATURE_DRAFT_OWNERSHIP_MISMATCH"});
  if(!existingDraft){
    const draft={envelopeReference:externalReference,externalReference,documentId:sourceDocumentId,title:"Staff Application — "+request.formType,ownerUid:actorUid,senderUid:actorUid,ownerEmail:actorEmail,recordOrigin,trialData:recordOrigin==="TRIAL",status:"Draft",documentType:"STAFF_APPLICATION",requestId:request.id,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
    const response=await fetch("https://firestore.googleapis.com/v1/projects/"+getFirebaseProjectId(env)+"/databases/(default)/documents/signatureEnvelopes?documentId="+encodeURIComponent(externalReference),{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({fields:signatureDraftFirestoreValue(draft).mapValue.fields})});
    if(!response.ok&&response.status!==409)throw new Error("Unable to persist the staff-form signature envelope reference.");
    if(response.status===409){const latest=await getFirestoreDocument(env,"signatureEnvelopes/"+externalReference,token);if(!latest)throw new Error("The staff-form signature reference could not be reconciled.");}
  }
  const ctx=buildEsignContext({
    env,verifyUser:async()=>({uid:actorUid,email:actorEmail,name:actorName}),
    sendInvitation:async({to,name,link,title,ownerName,expiresAt,onStage})=>sendEmailSigningInvitation({email:to,name,link,title,ownerName,expiresAt,smtpSend:payload=>smtpSend(env,payload),logger:console,onStage}),
    resolveEmailLinkProfileUid:async()=>null,logger:console,driveHelpers:{getDriveAccessToken,driveFetch},
    resolveEnvelopeDataEnvironment:async(reference,owner)=>{
      const raw=await getFirestoreDocument(env,"signatureEnvelopes/"+reference,token);
      const draft=raw?firestoreDocumentToPlain(raw):null;
      if(!draft||String(draft.ownerUid||"")!==String(typeof owner==="string"?owner:owner?.uid||""))throw Object.assign(new Error("The staff-form signature source draft could not be verified."),{status:403});
      return String(draft.recordOrigin||"").toUpperCase()==="TRIAL"?"TRIAL":"ACTUAL";
    }
  });
  if(existingDraft?.gatewayEnvelopeId){
    const existingEnvelope=await ctx.meta.get("envelopes",String(existingDraft.gatewayEnvelopeId));
    if(!existingEnvelope||String(existingEnvelope.externalReference||"")!==externalReference||String(existingEnvelope.documentId||"")!==sourceDocumentId)
      throw Object.assign(new Error("The previously created staff-form Gateway envelope could not be verified; refusing to create a duplicate signing envelope."),{status:409,code:"STAFF_SIGNATURE_ENVELOPE_RECONCILIATION_FAILED"});
    return{envelopeId:String(existingDraft.gatewayEnvelopeId),externalReference,signerUid,signerEmail,status:String(existingEnvelope.status||existingDraft.status||"Sent")};
  }
  const prior=await ctx.meta.get("documents",sourceDocumentId);
  if(prior&&(String(prior.sha256||"")!==digest||String(prior.ownerUid||"")!==String(actorUid)))throw Object.assign(new Error("The staff-form signature source document conflicts with a prior source."),{status:409});
  let sourceStorageId=String(prior?.primaryStorageId||"");
  if(!sourceStorageId){
    const stored=await ctx.storage.put({path:"Staff Applications/Working/"+sourceDocumentId+".pdf",bytes,contentType:"application/pdf",metadata:{idempotencyKey:"staff-form:"+request.id+":source",stampedSha256:digest,requestId:request.id,ownerUid:actorUid,state:"Staff Application Signature Source"}});
    sourceStorageId=String(stored.id||"");
    if(!sourceStorageId)throw new Error("The staff-form signature source PDF storage reference was not returned.");
  }
  const source={id:sourceDocumentId,status:"Stored",ownerUid:actorUid,ownerEmail:actorEmail,primaryStorageId:sourceStorageId,sha256:digest,fileSize:bytes.byteLength,fileName:sourceDocumentId+".pdf",title:"Staff Application — "+request.formType,classification:"Restricted",recordOrigin,createdAt:prior?.createdAt||new Date().toISOString()};
  if(!prior)await ctx.meta.create("documents",sourceDocumentId,source);
  const created=await createGatewayEnvelope(ctx,{uid:actorUid,email:actorEmail,name:actorName,isAdmin:false},{
    documentId:sourceDocumentId,title:source.title,classification:"Restricted",archives:["administrative-documents"],signingMode:"Sequential",
    externalReference,signers:[{identityType:"email-link",email:signerEmail,name:signerName,role:"Final Authorising Officer",order:1}],
    fields:[{fieldId:"STAFF-FINAL-SIGNATURE",type:"Signature",page:rendered.signaturePage,x:15,y:25,width:35,height:10,signerId:"S1",required:true}]
  });
  const updatedDraft={...(existingDraft||{}),envelopeReference:externalReference,externalReference,documentId:sourceDocumentId,gatewayEnvelopeId:created.envelopeId,status:created.status||"Sent",signers:[{signerId:"S1",uid:null,identityType:"email-link",email:signerEmail,name:signerName,role:"Final Authorising Officer",status:"Pending"}],recordOrigin,requestId:request.id,updatedAt:new Date().toISOString()};
  await updateFirestoreDocument(env,"signatureEnvelopes/"+externalReference,token,signatureDraftFirestoreValue(updatedDraft).mapValue.fields,Object.keys(updatedDraft));
  return{envelopeId:created.envelopeId,externalReference,signerUid,signerEmail,status:created.status};
}

const staffFormWorkflowRouter = createStaffFormWorkflowRouter({authenticateFirebaseRequest,readAccessAuthoritySession,getFirestoreAdminAccessToken,getFirestoreDocumentsByField,getFirestoreDocumentsByFieldIn,firestoreDocumentToPlain,createStaffFormSignatureEnvelope,json,corsHeaders});
const financialApprovalRouter = createFinancialApprovalRouter({authenticateFirebaseRequest,getFirestoreAdminAccessToken,getFirestoreDocumentsByField,getFirestoreDocumentsByFieldIn,firestoreDocumentToPlain,getFirestoreDocument,updateFirestoreDocument,verifyGatewaySigningAuthority:(...args)=>verifyGatewaySigningAuthority(...args),json,corsHeaders});
const authorityChainGatewayRouter = createAuthorityChainGatewayRouter({
  authenticateFirebaseRequest,
  getFirebaseProjectId,
  getFirestoreAdminAccessToken,
  getFirestoreDocument,
  getFirestoreDocumentsByField,
  firestoreDocumentToPlain,
  readAccessAuthoritySession,
  verifyGatewaySigningAuthority: (...args) => verifyGatewaySigningAuthority(...args),
  json,
  corsHeaders,
  fetchFn: fetch
});
const administrativeAppointmentRouter = createAdministrativeAppointmentRouter({
  authenticateFirebaseRequest,
  getFirebaseProjectId,
  getFirestoreAdminAccessToken,
  getFirestoreDocument,
  getFirestoreDocumentsByField,
  firestoreDocumentToPlain,
  readAccessAuthoritySession,
  verifyGatewaySigningAuthority: (...args) => verifyGatewaySigningAuthority(...args),
  json,
  corsHeaders,
  fetchFn: fetch
});
const externalFormsRouter = createExternalFormsRouter({
  authenticateFirebaseRequest,
  verifyExternalFormInitiator: async (request, env, claims) => {
    const uid = String(claims.user_id || claims.uid || "");
    const sessionId = String(request.headers.get("x-irpa-access-session") || "").trim();
    const session = await readAccessAuthoritySession(env, uid, sessionId);
    if (!session) throw Object.assign(new Error("Select your access authority first."), { status: 403, code: "ACCESS_AUTHORITY_REQUIRED" });
    if (session.authorityRole === "Board Secretary") throw Object.assign(new Error("Board Secretary authority cannot initiate external signature deliveries."), { status: 403, code: "BOARD_SECRETARY_CANNOT_INITIATE_EXTERNAL_DELIVERY" });
    return session;
  },
  getDocument: async (env, documentId) => {
    const token = await getFirestoreAdminAccessToken(env);
    const raw = await getFirestoreDocument(env, "documents/" + encodeURIComponent(documentId), token);
    return raw ? firestoreDocumentToPlain(raw) : null;
  },
  loadDocumentPdf: async (env, record) => {
    const fileId = String(record.sourceFileId || "");
    if (!fileId) throw Object.assign(new Error("The issued document has no archived source PDF."), { status: 409 });
    const accessToken = await getDriveAccessToken(env);
    const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media", {
      headers: { Authorization: "Bearer " + accessToken }
    });
    if (!response.ok) throw Object.assign(new Error("Unable to retrieve the issued source PDF from Drive."), { status: 502 });
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length < 8 || bytes.length > 10 * 1024 * 1024 || new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") {
      throw Object.assign(new Error("The archived source document is not a valid PDF within the 10 MB limit."), { status: 409 });
    }
    return bytes;
  },
  verifyExecutiveDirector: async (request, env, claims) => {
    const user = { uid: String(claims.user_id || claims.uid || ""), email: String(claims.email || ""), token: claims.token };
    const sessionId = String(request.headers.get("x-irpa-access-session") || "").trim();
    await requireSessionAuthority({ env, user, expectedRole: "Executive Director", sessionId });
    await verifyGatewaySigningAuthority(env, user, "Executive Director");
  },
  smtpSend: (env, message) => smtpSend(env, message),
  archiveSignedPdf: async (env, record) => {
    const firestoreToken = await getFirestoreAdminAccessToken(env);
    const raw = await getFirestoreDocument(env, "documents/" + encodeURIComponent(record.documentId), firestoreToken);
    const source = firestoreDocumentToPlain(raw) || {};
    let parents = source.archiveFolderId ? [String(source.archiveFolderId)] : [];
    const driveToken = await getDriveAccessToken(env);
    if (!parents.length && record.sourceFileId) {
      const sourceMeta = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(record.sourceFileId) + "?fields=parents", {
        headers: { Authorization: "Bearer " + driveToken }
      });
      if (sourceMeta.ok) parents = (await sourceMeta.json()).parents || [];
    }
    if (!parents.length) throw new Error("The issued document archive folder could not be resolved.");
    const boundary = "irpa-external-signed-" + crypto.randomUUID();
    const displayType = ["INVOICE", "DONOR_INVOICE", "DONOR_INVOICE_FUND_REQUEST"].includes(record.documentType) ? "INVOICE" : record.documentType;
    const metadata = { name: "IRPA-" + displayType + "-" + String(record.documentReference || record.documentId).replace(/[^A-Za-z0-9._-]/g, "-") + "-SIGNED.pdf", mimeType: "application/pdf", parents };
    const pdfBytes = Uint8Array.from(atob(record.signedPdfBase64), char => char.charCodeAt(0));
    const prefix = new TextEncoder().encode("--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(metadata) + "\r\n--" + boundary + "\r\nContent-Type: application/pdf\r\n\r\n");
    const suffix = new TextEncoder().encode("\r\n--" + boundary + "--");
    const body = new Uint8Array(prefix.length + pdfBytes.length + suffix.length);
    body.set(prefix); body.set(pdfBytes, prefix.length); body.set(suffix, prefix.length + pdfBytes.length);
    const uploaded = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink", {
      method: "POST", headers: { Authorization: "Bearer " + driveToken, "Content-Type": "multipart/related; boundary=" + boundary }, body
    });
    if (!uploaded.ok) throw new Error("Google Drive could not archive the signed external PDF.");
    const file = await uploaded.json();
    if (!file.id) throw new Error("Google Drive did not return an archived signed PDF ID.");
    await updateFirestoreDocument(env, "documents/" + encodeURIComponent(record.documentId), firestoreToken, {
      externalSignatureDeliveryId: { stringValue: record.id },
      externalSignatureStatus: { stringValue: "SIGNED" },
      externalSignedPdfFileId: { stringValue: file.id },
      externalSignedPdfWebViewLink: { stringValue: String(file.webViewLink || "") },
      externalSignedPdfSha256: { stringValue: record.signedPdfHash },
      externalSignedAt: { stringValue: record.signedAt }
    });
    return { fileId: file.id, webViewLink: file.webViewLink || null };
  },
  getArchivedSignedPdf: async (env, record) => {
    if (!record.signedPdfFileId) return null;
    const driveToken = await getDriveAccessToken(env);
    const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(record.signedPdfFileId) + "?alt=media", {
      headers: { Authorization: "Bearer " + driveToken }
    });
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  },
  notifyInitiator: async (env, record) => {
    if (!record.initiatorEmail) return;
    const displayType = ["INVOICE", "DONOR_INVOICE", "DONOR_INVOICE_FUND_REQUEST"].includes(record.documentType) ? "INVOICE" : record.documentType;
    await smtpSend(env, { to: record.initiatorEmail, subject: "IRPA external signature completed: " + displayType,
      text: "The external signature for " + displayType + " has been completed. Delivery reference: " + record.id + ".",
      html: "<p>The external signature for " + displayType + " has been completed.</p><p>Delivery reference: " + record.id + ".</p>" });
  }
});

const requestAuthorisationRouter = createRequestAuthorisationRouter({
  authenticateFirebaseRequest,
  readAccessAuthoritySession,
  verifyAuthority: async (env,claims,authorityRole) => {
    await verifyGatewaySigningAuthority(env,{
      uid:String(claims?.user_id||claims?.uid||""),
      email:String(claims?.email||""),
      token:claims?.token,
      firebaseClaims:claims?.firebaseClaims||{}
    },authorityRole);
    return {verified:true};
  },
  getFirestoreAdminAccessToken,
  getFirestoreDocument,
  getFirestoreDocumentsByField,
  firestoreDocumentToPlain,
  resolverDeps:{getFirestoreAdminAccessToken,getFirestoreDocumentsByField,firestoreDocumentToPlain},
  sendNotification: (env,message) => smtpSend(env,message),
  getIssuedDocument: async (env,documentId) => {
    const token = await getFirestoreAdminAccessToken(env);
    const raw = await getFirestoreDocument(env,"documents/"+encodeURIComponent(documentId),token);
    return raw ? firestoreDocumentToPlain(raw) : null;
  }
});

const documentGovernanceRouter = createDocumentGovernanceRouter({
  authenticateFirebaseRequest,
  readAccessAuthoritySession,
  verifyAuthority: async (env,claims,authorityRole) => {
    await verifyGatewaySigningAuthority(env,{
      uid:String(claims?.user_id||claims?.uid||""),
      email:String(claims?.email||""),
      token:claims?.token,
      firebaseClaims:claims?.firebaseClaims||{}
    },authorityRole);
    return {verified:true};
  },
  getFirestoreAdminAccessToken,
  getFirestoreDocument,
  getFirestoreDocumentsByField,
  firestoreDocumentToPlain,
  sendNotification: (env,message) => smtpSend(env,message)
});

async function loadCashReceiptOfficialStamp(env) {
  const token = await getFirestoreAdminAccessToken(env);
  const raw = await getFirestoreDocument(env, "stampAssets/executive-director", token);
  const asset = raw ? firestoreDocumentToPlain(raw) : null;
  const enabled = asset?.enabled === true || String(asset?.enabled || "").toLowerCase() === "true";
  if (!asset || !enabled || !String(asset.storageId || "").trim() || !String(asset.inkStorageId || "").trim() || !String(asset.inkSha256 || "").trim()) {
    return { verified: false, stampId: null, sha256: null, bytes: null };
  }
  const storageContext = buildEsignContext({
    env,
    verifyUser: async () => null,
    sendInvitation: async () => { throw new Error("Cash Receipt stamp adapter cannot send invitations."); },
    logger: console,
    driveHelpers: { getDriveAccessToken, driveFetch }
  });
  const storedBytes = await storageContext.storage.get(String(asset.inkStorageId));
  if (!storedBytes) return { verified: false, stampId: null, sha256: null, bytes: null };
  const bytes = storedBytes instanceof Uint8Array ? storedBytes : new Uint8Array(storedBytes);
  if (!bytes.length) return { verified: false, stampId: null, sha256: null, bytes: null };
  const digest = await hashCashReceiptBytes(bytes);
  if (digest !== String(asset.inkSha256 || "").toLowerCase()) {
    return { verified: false, stampId: null, sha256: null, bytes: null };
  }
  return { verified: true, stampId: "executive-director", sha256: digest, bytes };
}
async function getCashReceiptOfficialStamp({ env }) {
  const asset = await loadCashReceiptOfficialStamp(env);
  return { verified: asset.verified, stampId: asset.stampId, sha256: asset.sha256 };
}
async function applyCashReceiptOfficialStamp({ env, bytes }) {
  const asset = await loadCashReceiptOfficialStamp(env);
  if (!asset.verified || !asset.bytes) {
    const error = new Error("The stored official IRPA stamp is not enabled or failed SHA-256 verification.");
    error.status = 409;
    error.code = "CASH_RECEIPT_OFFICIAL_STAMP_UNAVAILABLE";
    throw error;
  }
  const stampedBytes = await stampCashReceiptPdf(bytes, asset.bytes, { page: 1, x: 36, y: 36, width: 120, height: 48 });
  return { bytes: stampedBytes, stampId: asset.stampId, stampSha256: asset.sha256 };
}

const documentLifecycleRouter = createDocumentLifecycleRouter({
  getFirebaseProjectId: env => getFirebaseProjectId(env),
  verifyCanonicalSignatureEnvelope,
  getDocumentAuthoritySession: async ({request,env,identity}) => readAccessAuthoritySession(env,identity.uid,String(request.headers.get("x-irpa-access-session")||"").trim()),
  verifyDocumentAuthority: async ({request,env,claims,identity,expectedRole}) => {
    const sessionId=String(request.headers.get("x-irpa-access-session")||"").trim();
    const user={uid:identity.uid,email:identity.email,token:claims.token};
    await requireSessionAuthority({env,user,expectedRole,sessionId});
    return verifyGatewaySigningAuthority(env,user,expectedRole);
  },
  fetch: (...args) => fetch(...args),
  getFirestoreAdminAccessToken: env => getFirestoreAdminAccessToken(env),
  getFirestoreDocumentsByField,
  issueIrpaDocument: (env,input) => issueIrpaDocumentTransaction(env,input),
  getCashReceiptOfficialStamp,
  applyCashReceiptOfficialStamp,
  assertGovernanceIssue: ({env,requestId,type}) => assertGovernanceIssue({env,requestId,type,store:createCloudflareGovernanceStore(env)}),
  markGovernanceIssued: ({env,record,actor,documentId,reference}) => markGovernanceIssued({store:createCloudflareGovernanceStore(env),record,actor,documentId,reference}),
  verifyIrpaDocument: (env,token) => verifyIrpaDocumentToken(env,token),
  renderIrpaVerificationPdf,
  findIrpaDocumentByReference: (env,reference) => findIrpaDocumentByReference(env,reference),
  allowedContentTypes: ALLOWED_CONTENT_TYPES,
  authenticateFirebaseRequest,
  getFirestoreDocument,
  getInstitutionalProfileForUser,
  getFirestoreDocumentsByEmail,
  resolveActivatedIdentity,
  getDriveAccessToken,
  driveFetch,
  storageReferences: env => {
    const storageContext=buildEsignContext({env,verifyUser:async()=>null,sendInvitation:async()=>{},logger:console,driveHelpers:{getDriveAccessToken,driveFetch}});
    return createStorageReference({drive:storageContext.storage,r2:createR2StorageAdapter(env.DOCUMENTS_R2||env.DOCUMENTS_BUCKET)});
  },
  findOrCreateFolder,
  updateFirestoreDocument,
  firestoreDocumentToPlain,
  commitDocumentAndAudit: commitFirestoreDocumentAndAudit,
  recordLifecycleFailure: recordDocumentLifecycleFailure,
  json,
  corsHeaders
});

const sharedDocumentPathwayRouter = createSharedDocumentPathway({
  authenticateFirebaseRequest,
  resolveActivatedIdentity,
  getFirestoreAdminAccessToken,
  getFirestoreDocument,
  getInstitutionalProfileForUser,
  getFirestoreDocumentsByEmail,
  getFirestoreDocumentsByField,
  getDriveAccessToken,
  findOrCreateFolder,
  updateFirestoreDocument,
  commitDocumentAndAudit: commitFirestoreDocumentAndAudit,
  firestoreDocumentToPlain,
  json,
  corsHeaders
});

const meetingPortalRouter = createMeetingPortalRouter({
  getFirebaseProjectId: env => getFirebaseProjectId(env),
  getFirestoreAdminAccessToken: env => getFirestoreAdminAccessToken(env),
  authenticateFirebaseRequest,
  sendEmail: (env, message) => sendWithRetry(() => smtpSend(env, message)),
  enforceMailRateLimit,
  json,
  corsHeaders
});

const meetingServicesRouter = createMeetingServicesRouter({
  authenticateFirebaseRequest,
  getFirebaseProjectId,
  getFirestoreAdminAccessToken,
  sendEmail: (env, message) => smtpSend(env, message),
  getGatewayEnvelopeStatus: async (ownerUid, env, envelopeId) => {
    const esignContext=buildEsignContext({env,verifyUser:async()=>null,sendInvitation:async()=>{},logger:console,driveHelpers:{getDriveAccessToken,driveFetch}});
    return getGatewayEnvelopeStatus(esignContext,{uid:String(ownerUid||""),isAdmin:false},envelopeId);
  },
  json,
  corsHeaders
});
const inductionMatchingRouter = createInductionMatchingRouter({
  authenticateFirebaseRequest,
  getFirebaseProjectId: env => getFirebaseProjectId(env),
  getFirestoreAdminAccessToken,
  getFirestoreDocument,
  json,
  corsHeaders
});

const invitationRemovalRouter = createInvitationRemovalRouter({
  authenticateFirebaseRequest,
  getFirebaseProjectId,
  getFirestoreAdminAccessToken,
  getFirestoreDocument,
  firestoreDocumentToPlain,
  json,
  corsHeaders
});

const loginContextRoute = createLoginContextRoute({
  authenticateFirebaseRequest,
  getFirestoreAdminAccessToken,
  getFirestoreDocument,
  getFirestoreDocumentsByField,
  firestoreDocumentToPlain,
  json,
  corsHeaders
});

const accessAuthoritySessionRoute = createAccessAuthoritySessionRoute({
  authenticateFirebaseRequest,
  verifyAuthority: async (env, claims, authorityRole) => verifyGatewaySigningAuthority(env, {
    uid:String(claims?.user_id || ""),
    email:String(claims?.email || ""),
    token:claims?.token,
    firebaseClaims:claims?.firebaseClaims || {}
  }, authorityRole),
  recordAudit: async (env, claims, details) => {
    const adminToken=await getFirestoreAdminAccessToken(env);
    const eventId="access-authority-denied-"+crypto.randomUUID();
    const fields=signatureDraftFirestoreValue({
      action:details.action,
      reasonCode:details.reasonCode,
      authorityRole:details.authorityRole,
      actorUid:String(claims?.user_id||""),
      actorEmail:String(claims?.email||"").trim().toLowerCase(),
      occurredAt:details.occurredAt,
      source:"Gateway access authority session"
    }).mapValue.fields;
    const response=await fetch("https://firestore.googleapis.com/v1/projects/"+getFirebaseProjectId(env)+"/databases/(default)/documents/audit?documentId="+encodeURIComponent(eventId),{
      method:"POST",headers:{Authorization:"Bearer "+adminToken,"Content-Type":"application/json"},body:JSON.stringify({fields})
    });
    if(!response.ok)throw new Error("Access-authority denial audit could not be persisted.");
  },
  json,
  corsHeaders
});

const bootstrapPrimaryAdministratorRoute = createBootstrapPrimaryAdministratorRoute({
  authenticateFirebaseRequest,
  getFirebaseAuthAdminAccessToken,
  getFirestoreAdminAccessToken,
  getFirebaseProjectId,
  json,
  corsHeaders
});

const smtpSelfcheckRoute = async (request, env) => {
  let claims;
  try { claims = await authenticateFirebaseRequest(request,env); }
  catch(error) { return json({ok:false,error:"Firebase authentication is required."},Number(error?.status)||401,corsHeaders(request)); }
  const uid=String(claims?.user_id||"").trim();
  if(!uid)return json({ok:false,error:"Owner or administrator authorization is required."},403,corsHeaders(request));
  let profile;
  try { profile=await getFirestoreDocument(env,"adminProfiles/"+uid,claims.token); }
  catch { return json({ok:false,error:"Owner or administrator authorization could not be verified."},403,corsHeaders(request)); }
  const role=String(profile?.fields?.role?.stringValue||"").trim().toLowerCase();
  const active=profile?.fields?.active?.booleanValue===true;
  if(!active||!["administrator","owner"].includes(role))return json({ok:false,error:"Owner or administrator authorization is required."},403,corsHeaders(request));
  const body=await request.json().catch(()=>null);
  const to=validateRecipient(body?.to);
  if(!to)return json({ok:false,error:"Enter a valid test email address."},400,corsHeaders(request));
  const messageId="<"+crypto.randomUUID()+"@irpa.or.tz>";
  const stages=[];
  const onStage=async(stageCode,outcome,smtpReplyCategory="UNKNOWN")=>{
    const event={stageCode,outcome,smtpReplyCategory};
    stages.push(event);
    try{await writeSmtpSelfcheckAudit(env,claims,event)}catch(error){console.error("SMTP self-check audit write failed",String(error?.name||"Error"));}
  };
  try{
    const smtpReply=await smtpSend(env,{to,subject:"IRPA Digital Signing SMTP self-check",text:"This is an administrator-requested SMTP delivery self-check for the IRPA Digital Board Governance System.",html:"<p>This is an administrator-requested SMTP delivery self-check for the IRPA Digital Board Governance System.</p>",fromName:"IRPA Digital Signing",messageId,onStage});
    return json({ok:true,to,stageCode:"SUBMIT",smtpReply:String(smtpReply||""),messageId,stages},200,corsHeaders(request));
  }catch(error){
    const stageCode=String(error?.stageCode||"SUBMIT");
    const smtpReplyCategory=classifySmtpReplyCategory(error,stageCode);
    return json({ok:false,error:"SMTP self-check failed.",to,stageCode,smtpReplyCategory,smtpReply:String(error?.message||"").match(/IRPA SMTP error \d{3}/i)?.[0]||null,messageId,stages},502,corsHeaders(request));
  }
};
const signatureRecoveryRouter = createSignatureRecoveryRouter({
  authenticateFirebaseRequest,
  getFirestoreDocument,
  buildContext: async (env,claims,user) => {
    const ctx = buildEsignContext({
      env,
      verifyUser: async () => user,
      sendInvitation: async () => { throw new Error("Read-only recovery routes do not send invitations."); },
      logger: console,
      driveHelpers: { getDriveAccessToken, driveFetch }
    });
    let adminTokenPromise;
    const getAdminToken = () => adminTokenPromise || (adminTokenPromise = getFirestoreAdminAccessToken(env));
    const allowedCollections = new Set(["envelopes","signatureEnvelopes","documents"]);
    ctx.firestore = {
      async get(collection,id) {
        if (!allowedCollections.has(collection)) throw new Error("Recovery Firestore collection is not permitted.");
        const adminToken = await getAdminToken();
        const raw = await getFirestoreDocument(env, collection + "/" + id, adminToken);
        return raw ? { ...(firestoreDocumentToPlain(raw) || {}), id } : null;
      },
      async listOwnedPage(collection, ownerUid, {admin=false,limit=25,cursors={}}={}) {
        if (!["envelopes","signatureEnvelopes"].includes(collection)) {
          throw new Error("Owner-scoped recovery listing is not permitted for this collection.");
        }
        const uid = String(ownerUid || "").trim();
        if (!uid) throw new Error("An authenticated recovery owner is required.");
        const safeLimit = Math.max(1, Math.min(50, Number.isInteger(Number(limit)) ? Number(limit) : 25));
        const queryPage = async (fieldName, cursor) => {
          const structuredQuery = {
            from: [{collectionId:collection}],
            ...(fieldName ? {where:{fieldFilter:{field:{fieldPath:fieldName},op:"EQUAL",value:{stringValue:uid}}}} : {}),
            orderBy:[{field:{fieldPath:"__name__"},direction:"ASCENDING"}],
            limit:safeLimit,
            ...(cursor ? {startAt:{values:[{referenceValue:cursor}],before:false}} : {})
          };
          const adminToken = await getAdminToken();
          const response = await fetch(
            `https://firestore.googleapis.com/v1/projects/${getFirebaseProjectId(env)}/databases/(default)/documents:runQuery`,
            {method:"POST",headers:{Authorization:`Bearer ${adminToken}`,"Content-Type":"application/json"},body:JSON.stringify({structuredQuery})}
          );
          if (!response.ok) {
            const error = new Error("Unable to retrieve a bounded owner-scoped recovery page.");
            error.status = response.status;
            error.code = "FIRESTORE_RECOVERY_QUERY_FAILED";
            throw error;
          }
          const rows = await response.json();
          const documents = (Array.isArray(rows) ? rows : []).filter(row=>row.document).map(row=>row.document);
          const lastName = documents.length ? String(documents[documents.length-1].name || "") : "";
          return {
            documents,
            nextCursor:documents.length===safeLimit && lastName ? lastName : null
          };
        };
        if (admin) {
          const page = await queryPage(null,cursors.admin || null);
          const items = page.documents.map(document=>{
            const id=String(document.name||"").split("/").pop();
            return id?{...(firestoreDocumentToPlain(document)||{}),id}:null;
          }).filter(Boolean);
          return {items,cursors:{admin:page.nextCursor},hasMore:Boolean(page.nextCursor),limit:safeLimit};
        }
        const fields=["createdBy","createdByUid","ownerUid","senderUid"];
        const pages=await Promise.all(fields.map(field=>queryPage(field,cursors[field]||null)));
        const byPath=new Map();
        for(const page of pages)for(const document of page.documents){
          const name=String(document?.name||"");
          const id=name.split("/").pop();
          if(id)byPath.set(name,{...(firestoreDocumentToPlain(document)||{}),id});
        }
        const nextCursors=Object.fromEntries(fields.map((field,index)=>[field,pages[index].nextCursor]));
        const items=[...byPath.values()].sort((a,b)=>String(a.id).localeCompare(String(b.id)));
        return {items,cursors:nextCursors,hasMore:Object.values(nextCursors).some(Boolean),limit:safeLimit};
      },
      async listOwned(collection,ownerUid,options={}) {
        const page=await this.listOwnedPage(collection,ownerUid,{...options,limit:50});
        return page.items;
      }
    };
    return ctx;
  },
  json,
  corsHeaders
});

const passwordRecoveryRouter = createPasswordRecoveryRouter({
  authenticateFirebaseRequest,
  getFirebaseAuthAdminAccessToken,
  getFirestoreAdminAccessToken,
  getFirestoreDocumentsByField,
  getFirebaseProjectId,
  firestoreDocumentToPlain,
  json,
  corsHeaders
});


const verifyGatewaySigningAuthority=createGatewaySigningAuthorityVerifier({
  getFirestoreAdminAccessToken,
  getFirestoreDocument,
  getFirestoreDocumentsByField,
  firestoreDocumentToPlain
});

async function verifyGatewayEmailSignerAuthority(env,email,requestedAuthorityRole="") {
  const normalized=String(email||"").trim().toLowerCase();
  if(!normalized)return {verified:false};
  const adminToken=await getFirestoreAdminAccessToken(env);
  const matches=[];
  for(const collectionName of ["members","employees"]){
    const rows=await getFirestoreDocumentsByField(env,collectionName,"email",normalized,adminToken);
    for(const row of rows){
      const id=String(row.name||"").split("/").pop();
      const profile={id,...(firestoreDocumentToPlain(row)||{}),sourceCollection:collectionName};
      const status=String(profile.status||profile.employmentStatus||profile.registrationStatus||"").trim().toLowerCase();
      if(!["active","activated"].includes(status)||profile.accountActivated===false)continue;
      matches.push(profile);
    }
  }
  if(matches.length!==1)return {verified:false};
  const profile=matches[0];
  const roles=gatewayAuthorityCandidates(profile);
  const requested=normalizeGatewayAuthority(requestedAuthorityRole);
  const matchedRole=requested?roles.find(role=>normalizeGatewayAuthority(role)===requested):(roles.length===1?roles[0]:null);
  if(!matchedRole)return {verified:false};
  const authorityRole=resolveGatewayAuthorityLabel(profile,matchedRole);
  if(!authorityRole)return {verified:false};
  const expiry=profile.authorityExpiresAt||profile.authorityExpiry||profile.authorityValidUntil||profile.validUntil||profile.expiresAt;
  if(expiry&&Date.parse(String(expiry))<=Date.now())return {verified:false};
  return {verified:true,authorityRole,sourceCollection:profile.sourceCollection,sourceRecordId:profile.id,department:String(profile.department||""),unit:String(profile.unit||profile.unitName||""),name:String(profile.displayName||profile.fullName||profile.name||normalized),verificationMethod:"Server-side exact Member/Employee register email and matrix-role match"};
}

const communicationsSiteRouter = createCommunicationsSiteRouter({
  authenticateFirebaseRequest,
  getFirestoreDocument,
  getFirestoreAdminAccessToken,
  getInstitutionalProfileForUser,
  firestoreDocumentToPlain,
  commitDocumentAndAudit: commitFirestoreDocumentAndAudit,
  json,
  corsHeaders
});

const metaOAuthRouter = createMetaOAuthRouter({
  authenticateFirebaseRequest,
  getFirestoreDocument,
  getInstitutionalProfileForUser,
  firestoreDocumentToPlain,
  json,
  corsHeaders
});

const accountBackupRouter = createAccountBackupRouter({ authenticateFirebaseRequest, getDriveAccessToken, corsHeaders, json });
const gisUnitRouter = createGisUnitRouter({ authenticateFirebaseRequest, getFirestoreAdminAccessToken, getDriveAccessToken });

const emergencyStorageDiscoveryRoute = createEmergencyStorageDiscoveryRoute({
  authenticateFirebaseRequest,
  getFirestoreDocument,
  getFirestoreAdminAccessToken,
  getFirebaseProjectId,
  firestoreFetch: (...args) => fetch(...args),
  corsHeaders
});


function featureFirestoreValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number" && Number.isInteger(value)) return { integerValue: String(value) };
  if (typeof value === "number") return { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(featureFirestoreValue) } };
  if (typeof value === "object") return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, featureFirestoreValue(item)])) } };
  return { stringValue: String(value) };
}
function featureFirestoreFields(fields) {
  return Object.fromEntries(Object.entries(fields || {}).map(([key, value]) => [key, featureFirestoreValue(value)]));
}
async function createFeatureFirestoreDocument(env, collection, id, token, fields) {
  const url = new URL("https://firestore.googleapis.com/v1/projects/" + getFirebaseProjectId(env) + "/databases/(default)/documents/" + collection);
  url.searchParams.set("documentId", cleanId(id));
  const response = await fetch(url.toString(), {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ fields: featureFirestoreFields(fields) })
  });
  if (response.status === 409) {
    const conflict = new Error("Feature-module record already exists.");
    conflict.status = 409;
    conflict.code = "FEATURE_MODULE_RECORD_EXISTS";
    throw conflict;
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const failure = new Error(String(body?.error?.message || "Unable to create feature-module record.").slice(0, 240));
    failure.status = response.status;
    failure.code = "FEATURE_MODULE_CREATE_FAILED";
    throw failure;
  }
  return response.json();
}


async function createFeatureModuleContext(moduleName, env) {
  const requireCollection = (collection, operation) =>
    assertFeatureModuleCollectionAccess(moduleName, collection, operation);
  const getAdminToken = () => getFirestoreAdminAccessToken(env);
  const esignContext = buildEsignContext({
    env,
    verifyUser: async () => null,
    sendInvitation: async () => { throw new Error("Feature modules cannot send signing invitations through this adapter."); },
    logger: console,
    driveHelpers: { getDriveAccessToken, driveFetch }
  });
  const storageContext = esignContext.storage;
  const readableStoragePrefixes = moduleName === "electronic-stamp"
    ? ["electronic-stamp/versions/"]
    : moduleName === "word-signing" ? ["word-signing/versions/"]
    : moduleName === "payment-sheet" || moduleName === "kcb-bank-transfer" ? ["payment-sheets/"] : [];
  const writableStoragePrefix = moduleName === "electronic-stamp" ? "electronic-stamp/versions/"
    : moduleName === "word-signing" ? "word-signing/versions/"
    : moduleName === "payment-sheet" ? "payment-sheets/" : null;
  const verifyExecutiveDirector = async user => {
    const identity = await assertActiveVerifiedFirebaseIdentity(user, uid => getFirebaseAuthUserByUid(env, uid));
    const authority = await verifyGatewaySigningAuthority(env, user, "Executive Director");
    if (authority?.verified !== true) {
      const failure = new Error("Executive Director authority is required.");
      failure.status = 403;
      failure.code = "ED_AUTHORITY_REQUIRED";
      throw failure;
    }
    return { ...identity, ...authority };
  };
  const paymentSheetAuthoriserDeps = {
    getFirestoreAdminAccessToken: () => getFirestoreAdminAccessToken(env),
    getFirestoreDocumentsByField: (...args) => getFirestoreDocumentsByField(env, ...args),
    firestoreDocumentToPlain,
    now: () => new Date()
  };
  const paymentSheetAuthoriserResolver = moduleName === "payment-sheet"
    ? createPaymentSheetAuthoriserResolver({...paymentSheetAuthoriserDeps,verifyExecutiveDirector})
    : undefined;
  const verifySelectedPaymentSheetAuthority = moduleName === "payment-sheet"
    ? createPaymentSheetSelectedAuthorityVerifier({
      readSession: (uid, sessionId) => readAccessAuthoritySession(env, uid, sessionId),
      verifyAuthority: (user, role) => verifyGatewaySigningAuthority(env, user, role)
    })
    : null;
  const resolvePaymentSheetAuthoriser = moduleName === "payment-sheet"
    ? async (user, request) => {
      const selected = await verifySelectedPaymentSheetAuthority({user,request});
      const authoriser = await paymentSheetAuthoriserResolver(user);
      return assertPaymentSheetAuthoriserMatchesSelectedAuthority(selected.session,authoriser);
    }
    : undefined;
  const resolvePaymentSheetAuthoriserEmail = moduleName === "payment-sheet"
    ? createPaymentSheetAuthoriserEmailResolver(paymentSheetAuthoriserDeps)
    : undefined;
  const resolvePaymentSheetAuthoriserUid = moduleName === "payment-sheet"
    ? createPaymentSheetAuthoriserUidResolver(paymentSheetAuthoriserDeps)
    : undefined;
  const sha256Bytes = async bytes => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map(value => value.toString(16).padStart(2, "0")).join("");
  const storage = Object.freeze({
    async get(path, id) {
      if (!readableStoragePrefixes.some(prefix => String(path || "").startsWith(prefix)) || !String(id || "").trim()) {
        const failure = new Error("Feature module storage read is not declared.");
        failure.code = "FEATURE_MODULE_STORAGE_FORBIDDEN";
        failure.status = 403;
        throw failure;
      }
      return storageContext.get(String(id));
    },
    async put(item) {
      if (!writableStoragePrefix || !String(item?.path || "").startsWith(writableStoragePrefix)) {
        const failure = new Error("Feature module storage write is not declared.");
        failure.code = "FEATURE_MODULE_STORAGE_FORBIDDEN";
        failure.status = 403;
        throw failure;
      }
      return storageContext.put(item);
    },
    async delete(path, id) {
      if (!readableStoragePrefixes.some(prefix => String(path || "").startsWith(prefix)) || !String(id || "").trim() || typeof storageContext.delete !== "function") {
        const failure = new Error("Feature module storage delete is not declared.");
        failure.code = "FEATURE_MODULE_STORAGE_FORBIDDEN"; failure.status = 403; throw failure;
      }
      return storageContext.delete(String(id));
    }
  });
  const signedDocuments = moduleName === "electronic-stamp" ? Object.freeze({
    async readCompletedPdf(envelopeId, user) {
      await verifyExecutiveDirector(user);
      const verification = await verifyCanonicalSignatureEnvelope(env, String(envelopeId || ""));
      if (verification?.ok !== true) {
        const failure = new Error("The completed signed PDF seal could not be verified: " + String(verification?.error || "canonical verification failed"));
        failure.status = 409;
        failure.code = "SIGNED_PDF_SEAL_VERIFICATION_FAILED";
        throw failure;
      }
      const envelope = verification.envelope;
      const origin = String(envelope.recordOrigin || envelope.dataEnvironment || "").toUpperCase();
      if (envelope.trialData === true || envelope.fixture === true || origin === "TRIAL" || origin === "TEST") {
        const failure = new Error("TRIAL and TEST signature fixtures are not eligible for electronic stamping.");
        failure.status = 403;
        failure.code = "STAMP_TRIAL_FIXTURE_BLOCKED";
        throw failure;
      }
      const ownerUid = String(envelope.createdBy || envelope.createdByUid || envelope.ownerUid || "").trim();
      if (!ownerUid) {
        const failure = new Error("The verified signed envelope has no owner UID.");
        failure.status = 409;
        failure.code = "SIGNED_ENVELOPE_OWNER_MISSING";
        throw failure;
      }
      const completed = await getCompletedDocumentForOwner(esignContext, { uid: ownerUid }, String(envelopeId));
      const completedHash = String(completed?.hash || "").toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(completedHash) || completedHash !== String(verification.finalHash || "").toLowerCase()) {
        const failure = new Error("The completed PDF bytes do not match the verified canonical signature hash.");
        failure.status = 409;
        failure.code = "SIGNED_PDF_FINAL_HASH_MISMATCH";
        throw failure;
      }
      return {
        ...completed,
        sealVerified: true,
        sealFinalHash: verification.finalHash,
        envelope: {
          id: String(envelopeId),
          ownerUid,
          title: String(envelope.title || envelope.documentTitle || completed.fileName || ""),
          documentId: envelope.documentId || null,
          externalReference: envelope.externalReference || null,
          completedAt: completed.completedAt,
          recordOrigin: envelope.recordOrigin || "ACTUAL",
          trialData: false,
          fixture: false
        }
      };
    }
  }) : null;
  const stampImages = moduleName === "electronic-stamp" ? Object.freeze({
    async readEnabled(user) {
      await verifyExecutiveDirector(user);
      const token = await getAdminToken();
      const raw = await getFirestoreDocument(env, "stampAssets/executive-director", token);
      const asset = raw ? firestoreDocumentToPlain(raw) : null;
      if (!asset || asset.enabled !== true || !asset.inkStorageId) {
        const failure = new Error("An enabled Executive Director stamp image with a saved ink derivative is required.");
        failure.status = 409;
        failure.code = "STAMP_IMAGE_NOT_ENABLED";
        throw failure;
      }
      const bytes = await storageContext.get(String(asset.inkStorageId));
      if (!(bytes instanceof Uint8Array) || !bytes.length) {
        const failure = new Error("The saved Executive Director stamp ink image is unavailable.");
        failure.status = 502;
        failure.code = "STAMP_IMAGE_UNAVAILABLE";
        throw failure;
      }
      const hash = await sha256Bytes(bytes);
      if (hash !== String(asset.inkSha256 || "").toLowerCase()) {
        const failure = new Error("The saved Executive Director stamp ink image failed SHA-256 verification.");
        failure.status = 409;
        failure.code = "STAMP_IMAGE_HASH_MISMATCH";
        throw failure;
      }
      return {
        enabled: true,
        bytes,
        sha256: hash,
        imageId: "executive-director",
        inkMode: asset.inkMode || "light-blue",
        inkColor: asset.inkColor || "#5AA9E6"
      };
    }
  }) : null;
  const myDocuments = moduleName === "electronic-stamp" ? Object.freeze({
    async createStampedVersionRecord(record, user) {
      await verifyExecutiveDirector(user);
      const envelopeId = String(record?.envelopeId || "");
      const documentId = cleanId(record?.documentId);
      const versionNumber = Number(record?.versionNumber);
      const versionId = String(record?.versionId || "");
      const expectedVersion = String(versionNumber).padStart(4, "0");
      const expectedVersionId = cleanId(envelopeId) + "-v" + expectedVersion;
      const expectedDocumentId = "STAMP-" + cleanId(envelopeId) + "-V" + expectedVersion;
      const expectedStoragePath = "electronic-stamp/versions/" + expectedVersionId + ".pdf";
      if (!envelopeId || !documentId || !Number.isInteger(versionNumber) || versionNumber < 1 ||
          versionId !== expectedVersionId || documentId !== expectedDocumentId ||
          String(record?.storagePath || "") !== expectedStoragePath ||
          !String(record?.storageId || "").trim() ||
          !/^[a-f0-9]{64}$/i.test(String(record?.sha256 || "")) ||
          !/^[a-f0-9]{64}$/i.test(String(record?.originalSha256 || "")) ||
          (record?.stampImageSha256 != null && !/^[a-f0-9]{64}$/i.test(String(record.stampImageSha256)))) {
        const failure = new Error("The stamped My Documents record is invalid.");
        failure.status = 400;
        failure.code = "STAMP_MY_DOCUMENT_RECORD_INVALID";
        throw failure;
      }
      const verification = await verifyCanonicalSignatureEnvelope(env, envelopeId);
      if (verification?.ok !== true) {
        const failure = new Error("The signed original seal could not be verified before creating its My Documents copy.");
        failure.status = 409;
        failure.code = "STAMP_MY_DOCUMENT_SEAL_INVALID";
        throw failure;
      }
      const envelope = verification.envelope;
      const ownerUid = String(envelope.createdBy || envelope.createdByUid || envelope.ownerUid || "").trim();
      if (!ownerUid || ownerUid !== String(record.ownerUid || "")) {
        const failure = new Error("The stamped copy owner does not match the verified envelope owner.");
        failure.status = 403;
        failure.code = "STAMP_MY_DOCUMENT_OWNER_MISMATCH";
        throw failure;
      }
      const origin = String(envelope.recordOrigin || envelope.dataEnvironment || "").toUpperCase();
      if (envelope.trialData === true || envelope.fixture === true || origin === "TRIAL" || origin === "TEST") {
        const failure = new Error("TRIAL and TEST signature fixtures cannot create stamped My Documents records.");
        failure.status = 403;
        failure.code = "STAMP_TRIAL_FIXTURE_BLOCKED";
        throw failure;
      }
      const storedBytes = await storageContext.get(String(record.storageId));
      if (!(storedBytes instanceof Uint8Array) || await sha256Bytes(storedBytes) !== String(record.sha256).toLowerCase()) {
        const failure = new Error("The stamped PDF failed storage read-back verification before My Documents indexing.");
        failure.status = 409;
        failure.code = "STAMP_MY_DOCUMENT_STORAGE_MISMATCH";
        throw failure;
      }
      const token = await getAdminToken();
      const existingRaw = await getFirestoreDocument(env, "documents/" + documentId, token);
      if (existingRaw) {
        const existing = firestoreDocumentToPlain(existingRaw) || {};
        if (existing.sourceEnvelopeId === envelopeId &&
            Number(existing.stampVersionNumber) === versionNumber &&
            String(existing.hash || existing.sha256 || "") === String(record.sha256).toLowerCase() &&
            String(existing.primaryStorageId || "") === String(record.storageId)) {
          return { id: documentId, created: false, idempotent: true };
        }
        const conflict = new Error("The deterministic stamped My Documents record ID is already occupied by different content.");
        conflict.status = 409;
        conflict.code = "STAMP_MY_DOCUMENT_ID_CONFLICT";
        throw conflict;
      }
      const now = String(record.createdAt || new Date().toISOString());
      const documentRecord = {
        id: documentId,
        documentId,
        ownerUid,
        status: "Stored",
        title: String(record.title || record.fileName || "Stamped signed PDF"),
        fileName: String(record.fileName || documentId + ".pdf"),
        contentType: "application/pdf",
        mimeType: "application/pdf",
        fileSize: Number(record.fileSize || storedBytes.length),
        size: Number(record.fileSize || storedBytes.length),
        primaryStorageId: String(record.storageId),
        hash: String(record.sha256).toLowerCase(),
        sha256: String(record.sha256).toLowerCase(),
        classification: "Internal",
        documentType: "Signed PDF",
        category: "Signed documents",
        archiveCategory: "Signed documents",
        authorizedUids: [],
        archives: [],
        recordOrigin: "ACTUAL",
        trialData: false,
        fixture: false,
        sourceEnvelopeId: envelopeId,
        envelopeId,
        sourceDocumentId: envelope.documentId || null,
        stampVersionId: String(record.versionId || ""),
        stampVersionNumber: versionNumber,
        originalSha256: String(record.originalSha256 || verification.finalHash).toLowerCase(),
        stampImageSha256: record.stampImageSha256 || null,
        stampPosition: record.position || null,
        stampOperation: String(record.operation || "APPLY"),
        stampAppliedBy: String(user.uid || ""),
        stampAppliedAt: now,
        storageProvider: "Google Drive",
        createdAt: now,
        updatedAt: now
      };
      try {
        await createFeatureFirestoreDocument(env, "documents", documentId, token, documentRecord);
      } catch (cause) {
        const racedRaw = await getFirestoreDocument(env, "documents/" + documentId, token);
        const raced = racedRaw ? firestoreDocumentToPlain(racedRaw) || {} : null;
        if (!raced || raced.sourceEnvelopeId !== envelopeId ||
            Number(raced.stampVersionNumber) !== versionNumber ||
            String(raced.hash || raced.sha256 || "") !== String(record.sha256).toLowerCase() ||
            String(raced.primaryStorageId || "") !== String(record.storageId)) throw cause;
      }
      return { id: documentId, created: true, idempotent: false };
    }
  }) : null;
  return Object.freeze({
    authenticate: async request => {
      const claims = await authenticateFirebaseRequest(request, env);
      const user = {
        uid: claims.user_id,
        token: claims.token,
        email: claims.email || "",
        emailVerified: claims.firebaseClaims?.emailVerified === true,
        disabled: false,
        roles: Array.isArray(claims.firebaseClaims?.irpaRoles) ? claims.firebaseClaims.irpaRoles : [],
        firebaseClaims: claims.firebaseClaims || {}
      };
      return Object.freeze({
        ...user,
        verifyExecutiveDirector: async () => verifyExecutiveDirector(user)
      });
    },
    ...(["payment-sheet", "kcb-bank-transfer"].includes(moduleName) ? {
      paymentSheetProcessor: env.PAYMENT_SHEET_PROCESSOR
    } : {}),
    paymentSheetEncryptionKey: String(env.IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY||""),
    ...(moduleName === "kcb-bank-transfer" ? {
      kcbBuni: Object.freeze({
        KCB_BUNI_ENVIRONMENT: String(env.KCB_BUNI_ENVIRONMENT || ""),
        KCB_BUNI_BASE_URL: String(env.KCB_BUNI_BASE_URL || ""),
        KCB_BUNI_TOKEN_URL: String(env.KCB_BUNI_TOKEN_URL || ""),
        KCB_BUNI_CLIENT_ID: String(env.KCB_BUNI_CLIENT_ID || ""),
        KCB_BUNI_CLIENT_SECRET: String(env.KCB_BUNI_CLIENT_SECRET || ""),
        KCB_BUNI_TRANSFER_CONTRACT_JSON: String(env.KCB_BUNI_TRANSFER_CONTRACT_JSON || ""),
        KCB_BUNI_PRODUCTION_APPROVED: String(env.KCB_BUNI_PRODUCTION_APPROVED || "")
      }),
      fetch: (...args) => fetch(...args)
    } : {}),
    paymentSheetActualDataGate: async () => {
      const token = await getFirestoreAdminAccessToken(env);
      const gate = await getFirestoreDocument(env, "systemSettings/actualDataAccess", token);
      const fields = gate?.fields || {};
      return fields.enabled?.booleanValue === true && fields.status?.stringValue === "OPEN" && fields.finalTestsAttested?.booleanValue === true;
    },
    resolvePaymentOversightAuthority: async (user, request) => {
      const selected = await verifySelectedPaymentSheetAuthority({user,request,allowedRoles:["Executive Director","Director Internal Oversight"]});
      return selected.session.authorityRole;
    },
    resolvePaymentSheetRequester: async user => resolvePaymentSheetRequester(env,user),
    resolvePaymentFinanceAuthority: async (user, designatedOffice) => resolvePaymentFinanceAuthorityForOffice(env,user,designatedOffice),
    resolvePaymentSeniorFinanceVerifier: async (user, preparerUid) => resolvePaymentSeniorFinanceVerifier(env,user,preparerUid),
    resolvePaymentExecutiveDirectorAuthority: async user => {
      const authority = await verifyGatewaySigningAuthority(env, user, "Executive Director");
      if (authority?.verified !== true || authority?.current !== true ||
          authority?.authorityRole !== "Executive Director" ||
          authority?.authorityCapacity !== "holder") return null;
      return authority;
    },
    resolvePaymentDioAuthority: async user => {
      const authority = await verifyGatewaySigningAuthority(env, user, "Director Internal Oversight");
      if (authority?.verified !== true || authority?.current !== true ||
          authority?.authorityRole !== "Director Internal Oversight" ||
          authority?.authorityCapacity !== "holder" ||
          !String(authority?.authoritySourceRecordId || "").trim()) return null;
      return authority;
    },
    resolvePaymentStaffEmail: async uid => {
      const account = await getFirebaseAuthUserByUid(env, String(uid || ""));
      const email = String(account?.email || "").trim().toLowerCase();
      if (!account || account.disabled === true || account.emailVerified !== true || !email) return null;
      return { email, emailVerified: true, disabled: false };
    },
    ...(moduleName === "payment-sheet" ? {resolvePaymentSheetAuthoriser,resolvePaymentSheetAuthoriserEmail,resolvePaymentSheetAuthoriserUid} : {}),
    verifyFreshEmail: async user => {
      const uid=String(user?.uid||"").trim();
      if(!uid)throw Object.assign(new Error("A verified Firebase account is required."),{status:401,code:"AUTH_REQUIRED"});
      const fresh=await getFirebaseAuthUserByUid(env,uid);
      const actualEmail=String(fresh?.email||"").trim().toLowerCase();
      if(fresh?.disabled===true||fresh?.emailVerified!==true||!actualEmail||actualEmail!==String(user?.email||"").trim().toLowerCase())throw Object.assign(new Error("Refresh and verify the exact email address before continuing."),{status:403,code:"FRESH_EMAIL_VERIFICATION_REQUIRED"});
      return {...user,email:actualEmail,emailVerified:true};
    },
    firestore: Object.freeze({
      async get(collection, id) {
        const name = requireCollection(collection, "get");
        const token = await getAdminToken();
        const document = await getFirestoreDocument(env, name + "/" + cleanId(id), token);
        return document ? { id: String(id), ...(firestoreDocumentToPlain(document) || {}) } : null;
      },
      async list(collection, field, value, limit = 100) {
        const name = requireCollection(collection, "list");
        const token = await getAdminToken();
        const boundedLimit = Math.min(5000, Math.max(1, Number(limit) || 100));
        let rows;
        if (field === undefined || field === null || String(field) === "") {
          rows = [];
          let cursor = null;
          const pageSize = 100;
          while (rows.length < boundedLimit) {
            const pageLimit = Math.min(pageSize, boundedLimit - rows.length);
            const structuredQuery = {
              from: [{ collectionId: name }],
              orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
              limit: pageLimit,
              ...(cursor ? { startAt: { values: [{ referenceValue: cursor }], before: false } } : {})
            };
            const response = await fetch(
              `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(String(env.FIREBASE_PROJECT_ID || ""))}/databases/(default)/documents:runQuery`,
              {
                method: "POST",
                headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
                body: JSON.stringify({ structuredQuery })
              }
            );
            if (!response.ok) {
              const failure = new Error("Unable to list the allow-listed feature-module register.");
              failure.status = response.status;
              failure.code = "FEATURE_MODULE_LIST_FAILED";
              throw failure;
            }
            const page = (await response.json()).filter(item => item.document).map(item => item.document);
            if (!page.length) break;
            rows.push(...page);
            const nextCursor = String(page[page.length - 1]?.name || "");
            if (page.length < pageLimit || !nextCursor || nextCursor === cursor) break;
            cursor = nextCursor;
          }
        } else {
          rows = await getFirestoreDocumentsByField(env, name, String(field), value, token, boundedLimit);
        }
        return rows.map(row => ({ id: String(row.name || "").split("/").pop(), ...(firestoreDocumentToPlain(row) || {}) }));
      },
      async create(collection, id, fields) {
        const name = requireCollection(collection, "create");
        const safeId = cleanId(id);
        if (!safeId) throw new Error("A valid feature-module record ID is required.");
        const token = await getAdminToken();
        return createFeatureFirestoreDocument(env, name, safeId, token, fields);
      },
      async update(collection, id, fields, mask) {
        const name = requireCollection(collection, "update");
        const safeId = cleanId(id);
        if (!safeId) throw new Error("A valid feature-module record ID is required.");
        const token = await getAdminToken();
        const existing = await getFirestoreDocument(env, name + "/" + safeId, token);
        if (!existing) {
          const failure = new Error("The feature-module record to update does not exist.");
          failure.status = 404;
          failure.code = "FEATURE_MODULE_RECORD_NOT_FOUND";
          throw failure;
        }
        return updateFirestoreDocument(env, name + "/" + safeId, token, featureFirestoreFields(fields), mask || Object.keys(fields || {}));
      },
      async nextNumber(counter,prefix) {
        if(moduleName!=="procurement") {
          const failure=new Error("Atomic number allocation is available only to the Procurement Gateway.");
          failure.status=403;failure.code="FEATURE_MODULE_COUNTER_FORBIDDEN";throw failure;
        }
        const allowedCounters=new Set(["vendorRegistrationNumber","requestNumber","documentReference","prNumber"]);
        const key=String(counter||"");
        if(!allowedCounters.has(key)||!/^IRPA-[A-Z]{2,8}$/.test(String(prefix||""))) {
          const failure=new Error("The requested Procurement number sequence is not allow-listed.");
          failure.status=403;failure.code="PROCUREMENT_COUNTER_FORBIDDEN";throw failure;
        }
        const token=await getAdminToken();
        const project=encodeURIComponent(String(env.FIREBASE_PROJECT_ID||""));
        const counterPath="projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents/systemSettings/procurementCounters";
        for(let attempt=0;attempt<4;attempt++) {
          const begin=await fetch("https://firestore.googleapis.com/v1/projects/"+project+"/databases/(default)/documents:beginTransaction",{
            method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({options:{readWrite:{}}})
          });
          if(!begin.ok) throw Object.assign(new Error("Unable to begin the Procurement numbering transaction."),{status:503,code:"PROCUREMENT_COUNTER_BEGIN_FAILED"});
          const transaction=(await begin.json()).transaction;
          const read=await fetch("https://firestore.googleapis.com/v1/projects/"+project+"/databases/(default)/documents:batchGet",{
            method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({documents:[counterPath],transaction})
          });
          if(!read.ok) throw Object.assign(new Error("Unable to read the Procurement number sequence."),{status:503,code:"PROCUREMENT_COUNTER_READ_FAILED"});
          const rows=await read.json();
          const found=rows.find(row=>row.found)?.found||null;
          const current=Number(found?.fields?.[key]?.integerValue||0);
          const next=current+1;
          if(!Number.isSafeInteger(next)||next<1) throw Object.assign(new Error("The Procurement number sequence is invalid."),{status:503,code:"PROCUREMENT_COUNTER_INVALID"});
          const now=new Date().toISOString();
          const write={
            update:{name:counterPath,fields:{[key]:{integerValue:String(next)},updatedAt:{timestampValue:now}}},
            updateMask:{fieldPaths:[key,"updatedAt"]},
            currentDocument:found?{updateTime:found.updateTime}:{exists:false}
          };
          const commit=await fetch("https://firestore.googleapis.com/v1/projects/"+project+"/databases/(default)/documents:commit",{
            method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({transaction,writes:[write]})
          });
          if(commit.ok) return String(prefix)+"-"+new Date().getFullYear()+"-"+String(next).padStart(5,"0");
          const failureBody=await commit.json().catch(()=>({}));
          const detail=String(failureBody?.error?.status||"");
          if(attempt<3&&(commit.status===409||detail==="ABORTED"||detail==="FAILED_PRECONDITION")) continue;
          throw Object.assign(new Error("Atomic Procurement number allocation failed."),{status:503,code:"PROCUREMENT_COUNTER_COMMIT_FAILED"});
        }
        throw Object.assign(new Error("Procurement number allocation conflicted repeatedly; retry the action."),{status:409,code:"PROCUREMENT_COUNTER_CONTENTION"});
      },
      async delete(collection, id) {
        const name = requireCollection(collection);
        if (moduleName !== "payment-sheet" || name !== "paymentSheets") {
          const failure = new Error("Payment-sheet cleanup may delete only paymentSheets records.");
          failure.status = 403; failure.code = "FEATURE_MODULE_DELETE_FORBIDDEN"; throw failure;
        }
        const safeId = cleanId(id);
        if (!safeId) throw new Error("A valid payment-sheet record ID is required.");
        const token = await getAdminToken();
        const url = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(String(env.FIREBASE_PROJECT_ID || "")) +
          "/databases/(default)/documents/" + encodeURIComponent(name) + "/" + encodeURIComponent(safeId);
        const response = await fetch(url, {method:"DELETE",headers:{Authorization:"Bearer " + token}});
        if (response.status === 404) return false;
        if (!response.ok) {
          const failure = new Error("Payment-sheet TRIAL record cleanup failed with HTTP " + response.status + ".");
          failure.status = response.status; failure.code = "PAYMENT_TRIAL_CLEANUP_FAILED"; throw failure;
        }
        return true;
      }
    }),
    storage,
    audit: Object.freeze({
      async write(id, fields) {
        const safeId = cleanId(id);
        if (!safeId) throw new Error("A valid audit event ID is required.");
        const token = await getAdminToken();
        const auditCollection = moduleName === "word-signing" ? "wordSigning_audit" : moduleName === "payment-sheet" ? "paymentSheets_audit" : moduleName === "procurement" ? "procurementAudit" : "stampVersions_audit";
        return createFeatureFirestoreDocument(env, auditCollection, safeId, token, fields);
      }
    }),
    ...(moduleName === "electronic-stamp" ? { signedDocuments, stampImages, myDocuments } : {}),
    mailer: Object.freeze({
      sendInvitation: message => sendInvitationEmail({
        email: message?.email,
        name: message?.name,
        link: message?.link,
        meetingAccess: message?.meetingAccess || null,
        smtpSend: payload => smtpSend(env, payload),
        logger: console
      }),
      ...(moduleName === "payment-sheet" ? {sendPaymentSheetLink: async message => {
        const recipient=validateRecipient(message?.email);
        const link=String(message?.link||"");
        const expectedOrigin=new URL(String(env.IRPA_APP_URL||"https://irpa-digital-board-governance.web.app")).origin;
        let parsed;
        try{parsed=new URL(link);}catch{throw new Error("Payment-sheet email link is invalid.");}
        if(!recipient||parsed.protocol!=="https:"||parsed.origin!==expectedOrigin||/[\r\n]/.test(link))throw new Error("Payment-sheet email recipient or secure link is invalid.");
        const kind=String(message?.kind||"");
        const isRequesterReturn=kind==="requester-notice"||kind==="requester-authorisation-notice";
        const isAuthoriser=kind==="authoriser";
        const introduction=kind==="owner"
          ?"You are receiving this link as the requester and payer. It is a confirmation step before the intended payment to the payee's account. Open the payment sheet to review the payment record and confirm the payee's receiving particulars before proceeding. This link does not approve or execute a bank or mobile-money transfer."
          :kind==="signer"
            ?"You are receiving this link as the payee. Review your assigned payment details, enter your own receiving particulars and sign. The requester has selected the payment method; you cannot change it from this link. Signing records confirmation only and does not execute a transfer."
            :isAuthoriser
              ?"You have been selected as the Payment Sheet authoriser. Open the dedicated authorisation page, sign in with your own IRPA-DBGS account, review the complete signed Payment Sheet and its confidential declaration, then confirm your saved Signature Profile signature for one payee row at a time. The invitation link identifies the document only; it does not grant access or authorisation."
              :kind==="requester-notice"
                ?"A payee has signed and confirmed their payment particulars. The Payment Sheet has returned to your authenticated requester register. Open the register to review the signed row and select a currently authorised Executive Director or active ED delegate. This link opens the requester workflow only; it does not authorise a row or execute a payment."
                :kind==="requester-authorisation-notice"
                  ?"A Payment Sheet authorisation decision has been recorded. Open your authenticated requester register to review the decision and the current status of each payee row. This link does not authorise another row or execute a payment."
                  :"A payment-sheet signing update is available. Open the secure IRPA link to review it.";
        const html='<p>'+escapeMailHtml(introduction)+'</p><p><a href="'+escapeMailHtml(link)+'">'+(isAuthoriser?"Open the Payment Sheet authorisation page":"Open the secure payment-sheet link")+'</a></p>';
        const subject=kind==="signer"?"Payment details — payee signature requested":kind==="owner"?"Payment confirmation — requester action required":isAuthoriser?"Payment Sheet authorisation — your signature required":isRequesterReturn?"Payment Sheet returned to requester — action required":"Payment sheet signature update";
        const text=introduction+"\n\n"+(isAuthoriser?"Open the Payment Sheet authorisation page":"Open the secure payment-sheet link")+": "+link;
        const result=await smtpSend(env,{to:recipient,subject,text,html,fromName:"IRPA Digital Signing"});
        return {accepted:true,result:String(result||"").slice(0,120)};
      }} : {}),
      ...(moduleName === "kcb-bank-transfer" ? {sendPaymentNotice: async message => {
        const recipient = normalizeRecipientEmail(message?.email);
        const subject = validateMailHeader(message?.subject || "IRPA payment workflow notification", "Subject");
        const text = String(message?.text || "").slice(0, 12000);
        if (!recipient || !subject.trim() || !text.trim() || /[\r\n]/.test(subject)) {
          throw new Error("A verified recipient, valid subject and payment notification text are required.");
        }
        const html = "<div style=\"font-family:Arial,sans-serif;line-height:1.6;color:#1f2937\"><pre style=\"font-family:Arial,sans-serif;white-space:pre-wrap\">" + escapeMailHtml(text) + "</pre></div>";
        const result = await smtpSend(env, { to: recipient, subject, text, html, fromName: "IRPA Finance" });
        return { accepted: true, messageId: String(result || "").slice(0, 160) };
      }} : {})    }),
    appUrl:String(env.IRPA_APP_URL||"https://irpa-digital-board-governance.web.app").replace(/\/$/,""),
    clock: () => new Date(),
    id: () => crypto.randomUUID(),
    verifyExecutiveDirector,
    corsHeaders: request => corsHeaders(request),
    verifyStampSessionAuthority: async (user, sessionId) => {
      try {
        return await readAccessAuthoritySession(env, user?.uid, sessionId);
      } catch {
        return null;
      }
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }
    if (url.pathname === "/api/auth/access-authority-session") {
      try { return await accessAuthoritySessionRoute(request, env); }
      catch (error) { return json({ok:false,error:"Access-authority session could not be saved.",reasonCode:"ACCESS_AUTHORITY_SESSION_FAILED"},Number(error?.status)||503,corsHeaders(request)); }
    }

    const featureModuleResponse = await dispatchFeatureModule(request, env, url.pathname, moduleName => createFeatureModuleContext(moduleName, env), {}, corsHeaders);
    if (featureModuleResponse) return featureModuleResponse;

    try {
      if (url.pathname === "/health") {
        const health = {
          ok: true,
          service: "IRPA Google Drive Gateway",
          storageProvider: "Google Drive",
          version: String(env.GIT_SHA || "unknown"),
          commit: String(env.GIT_SHA || "unknown"),
          firebaseProjectId: String(env.FIREBASE_PROJECT_ID || "unconfigured"),
          environment: String(env.IRPA_ENVIRONMENT || env.IRPA_WORKER_ENVIRONMENT || "production"),
          documentPathwayV2Enabled: documentPathwayFlags(env).enabled,
          documentPathwayV2CanaryCount: documentPathwayFlags(env).canaryCount,
          documentPathwayV2Mode: documentPathwayFlags(env).mode,
          officeDocumentUploadEnabled: officeDocumentUploadEnabled(env),
          documentIssuanceModuleEnabled: env.DOCUMENT_ISSUANCE_MODULE_ENABLED === "true",
          documentGovernanceEnforced: env.DOCUMENT_GOVERNANCE_ENFORCED === "true",
          externalFormDeliveryEnabled: env.EXTERNAL_FORM_DELIVERY_ENABLED === "true"
        };
        if (env.IRPA_ENVIRONMENT === "staging") {
          health.environment = "staging";
          health.esignModuleEnabled = env.ESIGN_MODULE_ENABLED === "true";
          health.authFunctionsEnabled = env.CLOUDFLARE_AUTH_FUNCTIONS_ENABLED === "true";
          health.driveMock = env.DRIVE_MOCK === "true";
        }
        return json(health, 200, corsHeaders(request));
      }

      if (url.pathname === "/oauth/start" && request.method === "POST") {
        return await startOAuth(request, env);
      }

      if (url.pathname === "/oauth/callback" && request.method === "GET") {
        return await oauthCallback(request, env);
      }

      // Normalize trailing slashes so portal upload/archive actions cannot be blocked by URL formatting.
      const pathname = url.pathname.replace(/\/+$/, "") || "/";
      const externalFormsResponse = await externalFormsRouter(request, env, pathname);
      if (externalFormsResponse) return new Response(externalFormsResponse.body, { status: externalFormsResponse.status, headers: { ...corsHeaders(request), ...Object.fromEntries(externalFormsResponse.headers) } });

      const accountBackupResponse = await accountBackupRouter(request, env, pathname);
      if (accountBackupResponse) return accountBackupResponse;
      const gisUnitResponse = await gisUnitRouter(request, env, pathname);
      if (gisUnitResponse) return gisUnitResponse;

      if (pathname === "/api/system/smtp-selfcheck" && request.method === "POST") return await smtpSelfcheckRoute(request, env);
      if (pathname === "/api/auth/password-reset/prepare" || pathname === "/api/auth/password-reset/clear") return await passwordRecoveryRouter(request, env, pathname);
      if (pathname === "/api/auth/bootstrap-primary-administrator") return await bootstrapPrimaryAdministratorRoute(request, env);
      if (pathname === "/api/auth/login-context") return await loginContextRoute(request, env);
      const appointmentResponse = await administrativeAppointmentRouter(request, env, pathname);
      if (appointmentResponse) return appointmentResponse;
      const authorityChainResponse = await authorityChainGatewayRouter(request, env, pathname);
      if (authorityChainResponse) return authorityChainResponse;

      if (pathname === "/api/system/release-readiness") return await createReleaseReadinessRoute({ authenticateFirebaseRequest, getFirestoreDocument, systemDiagnosticsRoute, actualDataAccessRoute, reconcileSignatureDocumentIds, corsHeaders })(request, env);
      if (pathname === "/api/signature-pathway/emergency-storage") return await emergencyStorageDiscoveryRoute(request, env);
      if (pathname === "/api/signature-pathway/drive-health") return await signatureDriveHealthRoute(request, env);

      const signatureRecoveryResponse = await signatureRecoveryRouter(request, env, pathname);
      if (signatureRecoveryResponse) return signatureRecoveryResponse;

      const authorizationOptionsResponse = request.url.includes("/api/authorization/approver-options") ? await approverAuthorisationRouter(request,env,"/api/authorization/approver-options") : null;
      if(authorizationOptionsResponse) return authorizationOptionsResponse;
      if(pathname === "/api/admin-profile/approver-authorisations" || pathname === "/api/my/initiator-portals") { const response = await approverAuthorisationRouter(request,env,pathname); if(response) return response; }
      if(pathname === "/api/admin-profile/form-template-authorisations") { const response = await formTemplateAuthorisationRouter(request,env,pathname); if(response) return response; }
      if(pathname.startsWith("/api/staff-form-workflow")) { const response = await staffFormWorkflowRouter(request,env,pathname); if(response) return response; }
      if(pathname === "/api/finance/portfolio/access" || pathname === "/api/finance/approval" || pathname === "/api/procurement/po/approval" || pathname === "/api/procurement/po/initiate" || pathname === "/api/procurement/po/approvers" || pathname === "/api/procurement/po/tasks" || pathname === "/api/finance/approval/tasks") { const response = await financialApprovalRouter(request,env,pathname); if(response) return response; }

      const meetingPortalResponse = await meetingPortalRouter(request, env, pathname);
      if (meetingPortalResponse) return meetingPortalResponse;

      const meetingServicesResponse = await meetingServicesRouter(request, env, pathname);
      if (meetingServicesResponse) return meetingServicesResponse;

      const inductionMatchingResponse = await inductionMatchingRouter(request, env, pathname);
      if (inductionMatchingResponse) return inductionMatchingResponse;
      const invitationRemovalResponse = await invitationRemovalRouter(request, env, pathname);
      if (invitationRemovalResponse) return invitationRemovalResponse;

      if (pathname.startsWith("/api/communications/meta/")) {
        const metaResponse = await metaOAuthRouter(request, env);
        if (metaResponse) return metaResponse;
      }

      const communicationsRouteResponse = await communicationsRoutes(request, env, { authenticateFirebaseRequest, getFirestoreDocument, getFirestoreCollectionDocuments, getFirestoreAdminAccessToken, getInstitutionalProfileForUser, firestoreDocumentToPlain, corsHeaders });
      if (communicationsRouteResponse) return communicationsRouteResponse;

      if (pathname.startsWith("/api/communications/")) {
        const communicationsResponse = await communicationsSiteRouter(request, env);
        if (communicationsResponse) return communicationsResponse;
      }

      if (pathname.startsWith("/api/shared-documents/")) {
        const sharedDocumentResponse = await sharedDocumentPathwayRouter(request, env, pathname);
        if (sharedDocumentResponse) return sharedDocumentResponse;
      }

      if (pathname.startsWith("/api/requests-authorisation/")) {
        const requestResponse = await requestAuthorisationRouter(request,env,pathname);
        if (requestResponse) return new Response(requestResponse.body,{status:requestResponse.status,headers:{...corsHeaders(request),...Object.fromEntries(requestResponse.headers)}});
      }

      if (pathname.startsWith("/api/document-governance/")) {
        const governanceResponse = await documentGovernanceRouter(request,env,pathname);
        if (governanceResponse) return new Response(governanceResponse.body,{status:governanceResponse.status,headers:{...corsHeaders(request),...Object.fromEntries(governanceResponse.headers)}});
      }

      if (pathname.startsWith("/api/document-lifecycle/") || pathname.startsWith("/v/")) {
        const lifecycleResponse = await documentLifecycleRouter(request, env);
        if (lifecycleResponse) return lifecycleResponse;
      }

      if (pathname === "/api/personnel-archive/provision" && request.method === "POST") {
        return await provisionAdministrativePersonnelArchive(request, env);
      }

      if (pathname === "/api/communication-media-archive/provision" && request.method === "POST") {
        return await provisionCommunicationMediaArchive(request, env);
      }

      if (pathname === "/api/research-archive/provision" && request.method === "POST") {
        return await provisionResearchKnowledgeArchive(request, env);
      }

      if (pathname === "/api/upload" && request.method === "POST") {
        return await upload(request, env);
      }

      if (pathname === "/api/upload-controlled-document/policy-check" && request.method === "POST") {
        return await controlledDocumentUploadPolicyCheck(request, env);
      }

      if (pathname === "/api/upload-controlled-document/register" && request.method === "POST") {
        return await registerControlledDocumentRecord(request, env);
      }
      if (pathname === "/api/upload-controlled-document" && request.method === "POST") {
        return await uploadControlledDocument(request, env);
      }

      if (pathname === "/api/signature-pathway/reconcile" && request.method === "POST") {
        return await reconcileSignatureDocumentIds(request, env);
      }
      if (pathname === "/api/signature/my-documents" && request.method === "GET") return await getSignatureOfficeDocumentsRoute(request,env);
      if (pathname === "/api/signature-workflow/list" && request.method === "GET") return await getSignatureWorkflowListRoute(request, env);
      if (pathname === "/api/signature-workflow/view" && request.method === "GET") return await getSignatureWorkflowViewRoute(request, env);
      if (pathname === "/api/signature-workflow/add-signer-dry-run" && request.method === "POST") return await addSignerDryRunRoute(request, env);
      if (pathname === "/api/signature-workflow/draft" && request.method === "POST") return await saveSignatureWorkflowDraftRoute(request, env);
      if (pathname === "/api/signature-workflow/mutate" && request.method === "POST") return await mutateSignatureWorkflowEnvelopeRoute(request, env);
      if (pathname === "/api/system/diagnostics" && request.method === "GET") return await systemDiagnosticsRoute(request, env);
      if (pathname === "/api/system/actual-data-access" && (request.method === "GET" || request.method === "POST")) return await actualDataAccessRoute(request, env);
      if (pathname === "/api/system/actual-data-access/diagnostic" && request.method === "GET") return await actualDataAccessDiagnosticRoute(request, env);
      if (pathname === "/api/members/reconcile-registered-identity-uids" && request.method === "POST") return await reconcileRegisteredIdentityUidsRoute(request, env);
      if (pathname === "/api/signature/authority" && request.method === "POST") return await updateSignerAuthorityRoute(request, env);

      if (pathname === "/api/signature-profile/folder" && request.method === "POST") {
        return await ensureSignatureProfileFolder(request, env);
      }
      if (pathname === "/api/signature-profile/finalize" && request.method === "POST") {
        return await finalizeSignatureProfileArchives(request, env);
      }
      if (pathname === "/api/document-archive/folder" && request.method === "POST") {
        return await ensureDocumentArchiveFolder(request, env);
      }
      if (pathname === "/api/document-archive/provision" && request.method === "POST") {
        return await provisionDocumentArchive(request, env);
      }
      if (pathname === "/api/meeting-archive/provision" && request.method === "POST") {
        return await provisionMeetingCategoryArchive(request, env);
      }
      if (pathname === "/api/meeting-archive/get" && request.method === "POST") {
        return await getMeetingCategoryArchive(request, env);
      }
      if (pathname === "/api/signed-document/archive" && request.method === "POST") {
        return await ensureSignedDocumentArchive(request, env);
      }
      if (pathname === "/api/signature-workflow/folder" && request.method === "POST") {
        return await ensureSignatureWorkflowFolder(request, env);
      }

      if (url.pathname === "/api/signature-file/download" && request.method === "POST") {
        return await downloadSignatureFile(request, env);
      }

      if (url.pathname === "/api/download" && request.method === "POST") {
        return await download(request, env);
      }

      if (url.pathname === "/api/delete" && request.method === "POST") {
        return json({ok:false,error:"Document deletion is suspended during the IRPA recovery window. No Drive file or register record was changed.",code:"DOCUMENT_DELETION_SUSPENDED"},423,corsHeaders(request));
      }
      if (url.pathname === "/api/signature/distribution/download-copy" && request.method === "POST") {
        return await downloadMySignatureCopy(request, env);
      }
      if (url.pathname === "/api/signature/distribution/delete-copy" && request.method === "POST") {
        return json({ok:false,error:"Personal signed-copy deletion is suspended during the IRPA recovery window. No signed PDF or audit record was changed.",code:"PERSONAL_COPY_DELETION_SUSPENDED"},423,corsHeaders(request));
      }

      if (url.pathname === "/api/invitations/redeem" && request.method === "POST") {
        try {
          return json(await withInvitationRetry(() => redeemInvitationToken(request.clone(), env), "redeem"), 200, corsHeaders(request));
        } catch (error) {
          if (error instanceof InvitationRedemptionError) {
            if (/expired|cancelled/i.test(String(error.message||""))) {
              await notifyInvitationAdministrator(request, env, error.message);
            }
            return json({ok:false,error:error.message}, error.status, corsHeaders(request));
          }
          console.error("Invitation redemption backend failure", error);
          return json({ok:false,error:"We could not complete this invitation right now. Please try again."}, 503, corsHeaders(request));
        }
      }

      if (url.pathname === "/api/invitations/session-state" && request.method === "POST") {
        try {
          const claims = await authenticateFirebaseRequest(request, env, {skipActivation:true});
          return json(await getInvitationSessionState(env, claims), 200, corsHeaders(request));
        } catch (error) {
          if (error instanceof InvitationRedemptionError) return json({ok:false,error:error.message}, error.status, corsHeaders(request));
          throw error;
        }
      }

      if (url.pathname === "/api/invitations/password-set" && request.method === "POST") {
        try {
          const claims = await authenticateFirebaseRequest(request, env, {skipActivation:true});
          return json(await withInvitationRetry(() => confirmInvitationPasswordSetup(request.clone(), env, claims), "password-set"), 200, corsHeaders(request));
        } catch (error) {
          if (error instanceof InvitationRedemptionError) return json({ok:false,error:error.message}, error.status, corsHeaders(request));
          const message=String(error?.message||"");
          if (message === "Firebase authentication is required." || message.startsWith("Invalid Firebase ID token") || message.startsWith("Invalid Firebase token") || message === "Firebase token is expired.") {
            return json({ok:false,error:"Your invitation session has expired. Please open the invitation link again."},401,corsHeaders(request));
          }
          console.error("Invitation password-set backend failure", error);
          return json({ok:false,error:"We could not activate your account right now. Please try again."}, 503, corsHeaders(request));
        }
      }
      if (url.pathname === "/api/send-invitation-email" && request.method === "POST") {
        return await sendGatewayInvitationEmail(request, env);
      }

      if (url.pathname === "/api/invitations/send" && request.method === "POST") {
        return await sendMemberInvitation(request, env);
      }

      if (url.pathname === "/api/signature-invitations/send" && request.method === "POST") {
        return await sendSignatureInvitation(request, env);
      }

      if (url.pathname === "/api/induction/lookup" && request.method === "POST") {
        return await lookupInductionRegistration(request, env);
      }

      if (url.pathname === "/api/session/profile" && request.method === "POST") {
        return await getSessionProfile(request, env);
      }

      if (env.ESIGN_MODULE_ENABLED === "true") {
        if (pathname === "/api/esign/cleanup" && request.method === "POST") {
          const claims = await authenticateFirebaseRequest(request, env);
          const admin = await getFirestoreDocument(env, `adminProfiles/${claims.user_id}`, claims.token);
          if (!admin?.fields?.active?.booleanValue) return json({ok:false,error:"Administrator authorization is required."},403,corsHeaders(request));
          const ctx = buildEsignContext({env,verifyUser:async()=>({uid:claims.user_id,isAdmin:true}),sendInvitation:async()=>{throw new Error("Cleanup context does not send invitations.");},logger:console,driveHelpers:{getDriveAccessToken,driveFetch}});
          return json(await runCleanup(ctx),200,corsHeaders(request));
        }
        if (isEsignPath(pathname)) {
          const persistCompletedSignatureEnvelope = async ({envelope,completion}) => {
            const token = await getFirestoreAdminAccessToken(env);
            const encode = value => {
              if (value === null || value === undefined) return {nullValue:null};
              if (typeof value === "boolean") return {booleanValue:value};
              if (typeof value === "number" && Number.isInteger(value)) return {integerValue:String(value)};
              if (typeof value === "number") return {doubleValue:value};
              if (Array.isArray(value)) return {arrayValue:{values:value.map(encode)}};
              if (typeof value === "object") return {mapValue:{fields:Object.fromEntries(Object.entries(value).map(([k,v])=>[k,encode(v)]))}};
              return {stringValue:String(value)};
            };
            const getDocument = async path => {
              const raw = await getFirestoreDocument(env,path,token);
              return firestoreDocumentToPlain(raw);
            };
            const updateDocument = async (path,fields) => updateFirestoreDocument(
              env,path,token,
              Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,encode(v)])),
              Object.keys(fields)
            );
            const mirrored=await persistSignatureMirror({envelope,completion,getDocument,updateDocument});
            if(String(envelope?.externalReference||"").startsWith("STAFFFORM-")){
              const requestId=String(envelope.externalReference).slice("STAFFFORM-".length);
              const requestRaw=await getFirestoreDocument(env,"staffFormWorkflowRequests/"+requestId,token);
              const requestData=requestRaw?firestoreDocumentToPlain(requestRaw):null;
              if(!requestData)throw new Error("The staff-form request linked to this completed signature envelope was not found.");
              const request={...requestData,id:requestId};
              const staffCtx=buildEsignContext({env,verifyUser:async()=>null,sendInvitation:async()=>{},logger:console,driveHelpers:{getDriveAccessToken,driveFetch}});
              const toFields=value=>signatureDraftFirestoreValue(value).mapValue.fields;
              const persistRequest=async current=>updateFirestoreDocument(env,"staffFormWorkflowRequests/"+requestId,token,toFields(current),Object.keys(current).filter(key=>key!=="id"));
              const appendAudit=async event=>{
                const auditId="staff-form-completion-"+requestId+"-"+String(event.event||"EVENT").toLowerCase().replace(/[^a-z0-9_-]/g,"-");
                const path="staffFormWorkflowAudit/"+auditId;
                if(!(await getFirestoreDocument(env,path,token)))await updateFirestoreDocument(env,path,token,toFields({id:auditId,requestId,...event}),Object.keys({id:auditId,requestId,...event}));
              };
              const resolveRequesterMyDocumentsDestination=async requesterUid=>{
                let profileRaw=await getFirestoreDocument(env,"employees/"+requesterUid,token);
                if(!profileRaw&&request.requesterEmail){
                  const matches=await getFirestoreDocumentsByField(env,"employees","email",String(request.requesterEmail).toLowerCase(),token,10);
                  profileRaw=(matches||[]).find(row=>String(firestoreDocumentToPlain(row)?.uid||"")===String(requesterUid))||null;
                }
                const profile=profileRaw?firestoreDocumentToPlain(profileRaw):null;
                const active=["active","activated","registered"].includes(String(profile?.status||profile?.employmentStatus||profile?.registrationStatus||"").toLowerCase());
                if(!profileRaw||!profile||String(profile.uid||"")!==String(requesterUid)||!active)throw new Error("The requester's active Employee Register profile could not be verified.");
                const ownerProfileId=String(profileRaw.name||"").split("/").pop()||String(profile.id||requesterUid);
                const driveToken=await getDriveAccessToken(env);
                const rootId=await findOrCreateFolder(env,driveToken,getDriveRootFolderName(env));
                const myDocumentsId=await findOrCreateFolder(env,driveToken,"My Documents",rootId,{irpaGovernanceFolder:true,purpose:"Personal My Documents"});
                const completedId=await findOrCreateFolder(env,driveToken,"Completed Signed Documents",myDocumentsId,{irpaGovernanceFolder:true,purpose:"Completed signed documents in personal My Documents"});
                const profileFolderId=await findOrCreateFolder(env,driveToken,"IRPA-PROFILE-"+ownerProfileId,completedId,{irpaGovernanceFolder:true,purpose:"Requester completed staff applications",ownerUid:String(requesterUid),ownerProfileId});
                const folder=await driveFetch(env,driveToken,"/drive/v3/files/"+encodeURIComponent(profileFolderId)+"?fields=id,name,mimeType,parents,description,trashed");
                let folderMetadata={};try{folderMetadata=JSON.parse(String(folder.description||"{}"));}catch{}
                if(folder.trashed===true||folder.mimeType!=="application/vnd.google-apps.folder"||!(folder.parents||[]).includes(completedId)||String(folderMetadata.ownerUid||"")!==String(requesterUid)||String(folderMetadata.ownerProfileId||"")!==ownerProfileId)
                  throw new Error("The requester's My Documents folder ownership could not be verified.");
                return{ownerProfileId,profileFolderId};
              };
              const issueStaffApplicationDocument=async(current,options)=>{
                const gatewayEnvelope=await staffCtx.meta.get("envelopes",options.envelopeId);
                if(!gatewayEnvelope||gatewayEnvelope.status!=="Completed"||gatewayEnvelope.completion?.finalHash!==options.finalHash)throw new Error("The canonical completed Gateway envelope changed before official staff-application issuance.");
                const signedBytes=await staffCtx.storage.get(gatewayEnvelope.completion.primaryStorageId);
                if(!(signedBytes instanceof Uint8Array)||!signedBytes.length||await hashCashReceiptBytes(signedBytes)!==options.finalHash)throw new Error("The canonical signed PDF failed SHA-256 verification before issuance.");
                const documentId="IRPA-SA-"+String(current.id).replace(/[^A-Za-z0-9]/g,"").slice(0,16).toUpperCase();
                let raw=await getFirestoreDocument(env,"documents/"+documentId,token);
                let issued=raw?firestoreDocumentToPlain(raw):null;
                if(issued&&(String(issued.requestId||"")!==String(current.id)||String(issued.signatureFinalHash||"").toLowerCase()!==String(options.finalHash).toLowerCase()))
                  throw new Error("The deterministic STAFF_APPLICATION document ID is already bound to a different request or signature hash.");
                if(!issued){
                  issued=await issueIrpaDocumentTransaction(env,{
                    type:"STAFF_APPLICATION",year:new Date().getUTCFullYear(),fixtureDocumentId:documentId,
                    ownerUid:current.requesterUid,ownerEmail:current.requesterEmail,department:"Human Resources",portal:"Staff Applications",
                    fields:{requestId:current.id,formType:current.formType,requesterName:current.requesterName,requesterEmployeeNumber:current.requesterEmployeeNumber||"",requesterAppointment:current.requesterAppointment||"",applicationPayload:current.payload||{},authorisingOffice:current.authorisingOffice||"",authorisingOfficerUid:current.authorisingOfficerUid||"",authorisingOfficerName:current.authorisingOfficerName||"",authorisedAt:(current.audit||[]).filter(item=>item.event==="APPROVE").at(-1)?.at||current.allAuthorisationsCompleteAt||null,financeStatus:current.financeStatus||"NOT_APPLICABLE",paymentTransactionReference:current.paymentTransactionReference||null,signatureEnvelopeId:options.envelopeId,signatureFinalHash:options.finalHash,signatureEvidenceIds:gatewayEnvelope.completion.cryptographicEvidenceIds||[],signatureCompletedAt:gatewayEnvelope.completion.completedAt}
                  });
                  raw=await getFirestoreDocument(env,"documents/"+documentId,token);
                  issued=raw?firestoreDocumentToPlain(raw):issued;
                }
                let storageId=String(issued?.sourceFileId||issued?.primaryStorageId||"");
                const fileName=String(issued?.fileName||gatewayEnvelope.completion.fileName||("IRPA-"+documentId+"-signed.pdf"));
                if(!storageId){
                  const stored=await staffCtx.storage.put({path:"Document Archives/Administrative Documents/Restricted/"+documentId+"/"+fileName,bytes:signedBytes,contentType:"application/pdf",metadata:{idempotencyKey:options.idempotencyKey,stampedSha256:options.finalHash,documentId,requestId:current.id,envelopeId:options.envelopeId,state:"Official Issued Staff Application"}});
                  storageId=stored.id;
                }
                const issuedAt=String(issued?.issuedAt||new Date().toISOString());
                await updateFirestoreDocument(env,"documents/"+documentId,token,toFields({status:"ISSUED",issuanceStatus:"ISSUED",approvalStatus:"APPROVED",sourceFileId:storageId,primaryStorageId:storageId,fileId:storageId,fileName,contentType:"application/pdf",sha256:options.finalHash,finalHash:options.finalHash,signatureEnvelopeId:options.envelopeId,signatureVerificationStatus:"VERIFIED",signatureCompletedAt:gatewayEnvelope.completion.completedAt,issuedAt,requestId:current.id,archiveReference:current.archiveReference||null}),["status","issuanceStatus","approvalStatus","sourceFileId","primaryStorageId","fileId","fileName","contentType","sha256","finalHash","signatureEnvelopeId","signatureVerificationStatus","signatureCompletedAt","issuedAt","requestId","archiveReference"]);
                return{issued:true,documentId,reference:String(issued?.reference||""),sha256:options.finalHash,issuedAt,storageId};
              };
              const fileIssuedStaffFormInMyDocuments=async(issuedDocument,{requesterUid,destination,idempotencyKey})=>{
                const raw=await getFirestoreDocument(env,"documents/"+issuedDocument.documentId,token);
                const document=raw?firestoreDocumentToPlain(raw):null;
                if(!document||document.status!=="ISSUED"||String(document.ownerUid||"")!==String(requesterUid)||String(document.sha256||"").toLowerCase()!==String(issuedDocument.sha256).toLowerCase())throw new Error("The issued STAFF_APPLICATION record is not owned by the requester or does not match the signed PDF hash.");
                const sourceId=String(document.sourceFileId||document.primaryStorageId||"");
                const bytes=sourceId?await staffCtx.storage.get(sourceId):null;
                if(!(bytes instanceof Uint8Array)||await hashCashReceiptBytes(bytes)!==issuedDocument.sha256)throw new Error("The issued staff-application PDF failed integrity verification before My Documents filing.");
                const fileName=String(document.fileName||("IRPA-"+issuedDocument.documentId+".pdf"));
                const stored=await staffCtx.storage.put({path:fileName,parentFolderId:destination.profileFolderId,bytes,contentType:"application/pdf",metadata:{idempotencyKey,stampedSha256:issuedDocument.sha256,ownerUid:requesterUid,ownerProfileId:destination.ownerProfileId,documentId:issuedDocument.documentId,requestId:request.id,state:"Official Issued Staff Application — My Documents"}});
                await updateFirestoreDocument(env,"documents/"+issuedDocument.documentId,token,toFields({myDocumentsFileId:stored.id,myDocumentsOwnerProfileId:destination.ownerProfileId,myDocumentsProfileFolderId:destination.profileFolderId,myDocumentsFiledAt:new Date().toISOString()}),["myDocumentsFileId","myDocumentsOwnerProfileId","myDocumentsProfileFolderId","myDocumentsFiledAt"]);
                return{filed:true,fileId:stored.id,ownerProfileId:destination.ownerProfileId,profileFolderId:destination.profileFolderId,sha256:issuedDocument.sha256,filedAt:new Date().toISOString()};
              };
              const notifyStaffFormRequester=async(requesterUid,details)=>{
                const email=String(request.requesterEmail||"").trim().toLowerCase();
                if(!email||String(request.requesterUid)!==String(requesterUid))throw new Error("The requester's verified email is unavailable for completion notification.");
                const notificationId="STAFFFORM-"+String(requestId);
                const path="staffFormNotifications/"+notificationId;
                const existingRaw=await getFirestoreDocument(env,path,token);
                const existing=existingRaw?firestoreDocumentToPlain(existingRaw):null;
                if(existing?.status==="SENT")return{sent:true,notificationId,sentAt:existing.sentAt};
                if(existing?.status==="SENDING")throw new Error("The staff-form requester notification is already in progress and will not be duplicated.");
                const startedAt=new Date().toISOString();
                await updateFirestoreDocument(env,path,token,toFields({notificationId,requestId,requesterUid,email,documentId:details.documentId,reference:details.reference,fileId:details.fileId,status:"SENDING",idempotencyKey:details.idempotencyKey,startedAt}),["notificationId","requestId","requesterUid","email","documentId","reference","fileId","status","idempotencyKey","startedAt"]);
                const subject="Your IRPA staff application is complete";
                const textBody="Dear "+request.requesterName+",\n\nYour staff application has completed its final authorised internal signature, official issuance and filing in My Documents.\n\nDocument reference: "+details.reference+"\nOpen your completed document: https://drive.google.com/file/d/"+encodeURIComponent(details.fileId)+"/view\n\nIRPA Digital Board Governance System";
                const htmlBody="<p>Dear "+escapeMailHtml(request.requesterName)+",</p><p>Your staff application has completed its final authorised internal signature, official issuance and filing in My Documents.</p><p><strong>Document reference:</strong> "+escapeMailHtml(details.reference)+"</p><p><a href=\"https://drive.google.com/file/d/"+encodeURIComponent(details.fileId)+"/view\">Open your completed document</a></p><p>IRPA Digital Board Governance System</p>";
                try{
                  const result=await smtpSend(env,{to:email,subject,text:textBody,html:htmlBody,fromName:"IRPA Staff Applications"});
                  const sentAt=new Date().toISOString();
                  await updateFirestoreDocument(env,path,token,toFields({status:"SENT",sentAt,providerMessageId:String(result?.messageId||result||"").slice(0,240)}),["status","sentAt","providerMessageId"]);
                  return{sent:true,notificationId,sentAt};
                }catch(error){
                  await updateFirestoreDocument(env,path,token,toFields({status:"FAILED",failedAt:new Date().toISOString(),failureCode:"SMTP_DELIVERY_FAILED"}),["status","failedAt","failureCode"]);
                  throw error;
                }
              };
              await runStaffFormVerifiedCompletion({
                request,envelopeId:envelope.id,
                verifyCanonicalSignatureEnvelope:id=>verifyCanonicalSignatureEnvelopeRecord(staffCtx,id),
                resolveRequesterMyDocumentsDestination,
                issueStaffApplicationDocument,
                fileIssuedStaffFormInMyDocuments,
                notifyStaffFormRequester,
                persistRequest,
                appendAudit
              });
            }
            return mirrored;
          };
          const persistSignerProgress = async ({envelope}) => {
            const token = await getFirestoreAdminAccessToken(env);
            const encode = value => {
              if (value === null || value === undefined) return {nullValue:null};
              if (typeof value === "boolean") return {booleanValue:value};
              if (typeof value === "number" && Number.isInteger(value)) return {integerValue:String(value)};
              if (typeof value === "number") return {doubleValue:value};
              if (Array.isArray(value)) return {arrayValue:{values:value.map(encode)}};
              if (typeof value === "object") return {mapValue:{fields:Object.fromEntries(Object.entries(value).map(([k,v])=>[k,encode(v)]))}};
              return {stringValue:String(value)};
            };
            const getDocument = async path => {
              const raw = await getFirestoreDocument(env,path,token);
              return firestoreDocumentToPlain(raw);
            };
            const updateDocument = async (path,fields) => updateFirestoreDocument(
              env,path,token,
              Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,encode(v)])),
              Object.keys(fields)
            );
            return persistSignerProgressMirror({envelope,getDocument,updateDocument});
          };
          const ctx = buildEsignContext({
            env,
            persistCompletedSignatureEnvelope,
            persistSignerProgress,
            resolveEnvelopeDataEnvironment: async (externalReference,owner) => {
              const ownerUid=String(typeof owner==="string"?owner:owner?.uid||"").trim();
              if(!externalReference||!ownerUid)throw Object.assign(new Error("The source signing draft identity is incomplete."),{status:409});
              const adminToken=await getFirestoreAdminAccessToken(env);
              const snapshot=await getFirestoreDocument(env,`signatureEnvelopes/${externalReference}`,adminToken);
              const draft=firestoreDocumentToPlain(snapshot)||null;
              if(!draft||String(draft.ownerUid||"")!==ownerUid)throw Object.assign(new Error("The source signing draft could not be verified for this owner."),{status:403});
              const origin=String(draft.recordOrigin||"").trim().toUpperCase();
              if(!["TRIAL","PRODUCTION"].includes(origin))throw Object.assign(new Error("The source signing draft has no valid recorded data environment."),{status:409});
              if(!officeDocumentAttributionEnabled(env))return origin==="TRIAL"?"TRIAL":"ACTUAL";
              const sessionId=String(owner?.accessAuthoritySessionId||"").trim();
              if(!sessionId)throw Object.assign(new Error("Select the verified office authority again before creating the Gateway envelope."),{status:403,code:"ACCESS_AUTHORITY_REQUIRED"});
              const authorityRequest={headers:new Headers({"x-irpa-access-session":sessionId})};
              const claims={user_id:ownerUid,email:owner?.email||"",emailVerified:owner?.emailVerified===true,token:owner?.token||"",firebaseClaims:{emailVerified:owner?.emailVerified===true}};
              const officeContext=await resolveSignatureOfficeContext(authorityRequest,env,claims,adminToken);
              const officeAttribution=resolveDocumentOfficeAttribution({enabled:true,authenticatedUid:ownerUid,selectedAuthority:officeContext.session.authorityRole,authorityVerification:officeContext.verification,officeProfileId:officeContext.officeProfileId});
              if(String(draft.ownerProfileId||"")!==officeContext.officeProfileId||String(draft.ownerProfileFolderId||"")!==officeContext.ownerProfileFolderId)throw Object.assign(new Error("The saved draft office profile or profile folder no longer matches the selected authority."),{status:409,code:"OFFICE_PROFILE_DRAFT_MISMATCH"});
              if(String(draft.ownerAuthorityRole||"")!==officeAttribution.ownerAuthorityRole||String(draft.ownerAuthorityCapacity||"")!==officeAttribution.ownerAuthorityCapacity||String(draft.ownerAuthorityDelegationId||"")!==String(officeAttribution.ownerAuthorityDelegationId||""))throw Object.assign(new Error("The saved draft authority or delegation has changed; create a new draft under the current authority."),{status:409,code:"OFFICE_AUTHORITY_DRAFT_MISMATCH"});
              if(!officeDelegationScopeAllowsDocument(officeContext.verification,draft))throw Object.assign(new Error("The active office delegation does not cover this document type."),{status:403,code:"OFFICE_DELEGATION_SCOPE_DENIED"});
              return {dataEnvironment:origin==="TRIAL"?"TRIAL":"ACTUAL",officeAttribution:{...officeAttribution,ownerProfileFolderId:officeContext.ownerProfileFolderId}};
            },
            verifyUser: async req => {
              const claims = await authenticateFirebaseRequest(req, env);
              const adminToken = await getFirestoreAdminAccessToken(env);
              const admin = await getFirestoreDocument(env, `adminProfiles/${claims.user_id}`, adminToken);
              const member = await getFirestoreDocument(env, `members/${claims.user_id}`, adminToken);
              const employee = await getFirestoreDocument(env, `employees/${claims.user_id}`, adminToken);
              const memberData=firestoreDocumentToPlain(member)||{};
              const employeeData=firestoreDocumentToPlain(employee)||{};
              const adminData=firestoreDocumentToPlain(admin)||{};
              const ownerProfile={...adminData,...memberData,...employeeData};
              const roleValues=[adminData,memberData,employeeData].flatMap(record=>[record.role,record.roles,record.assignedRoles]).flatMap(value=>Array.isArray(value)?value:typeof value==="string"?value.split(","):[]).map(value=>String(value||"").trim()).filter(Boolean);
              return {uid:claims.user_id,email:claims.email||"",emailVerified:claims.firebaseClaims?.emailVerified===true,name:String(ownerProfile.displayName||ownerProfile.fullName||ownerProfile.name||claims.name||claims.email||"IRPA Document Owner"),token:claims.token,role:ownerProfile.role||"",roles:[...new Set(roleValues)],assignedRoles:[...new Set(roleValues)],accessAuthoritySessionId:String(req.headers.get("x-irpa-access-session")||""),isAdmin:Boolean(admin?.fields?.active?.booleanValue),isOwner:adminData.isOwner===true||String(adminData.role||"").trim().toLowerCase()==="owner"||ownerProfile.isOwner===true||String(ownerProfile.role||"").trim().toLowerCase()==="owner"};
            },
            getAccessAuthoritySession: async user => readAccessAuthoritySession(
              env,user?.uid,user?.accessAuthoritySessionId
            ),
            verifyExecutiveDirector: async user => {
              await requireSessionAuthority({
                env,
                user,
                expectedRole:"Executive Director",
                sessionId:user?.accessAuthoritySessionId
              });
              const identity = await assertActiveVerifiedFirebaseIdentity(
                user,
                uid => getFirebaseAuthUserByUid(env, uid)
              );
              const authority = await verifyGatewaySigningAuthority(env, user, "Executive Director");
              return { ...identity, ...authority, authorityRole:"Executive Director", authoritySource:"access authority gate session" };
            },
            sendInvitationAudit: async details => {
              const message=buildSigningInvitationAuditMessage(details);
              return smtpSend(env,{...message,fromName:"IRPA Digital Signing"});
            },
            sendInvitation: async ({to,name,link,emailLink,emailSigningModule,title,ownerName,expiresAt,envelopeId,signerId,position,positionCount,invitationKind="creation",onStage,onAudit}) => {
              const recipient=validateRecipient(to);
              const messageId="<"+crypto.randomUUID()+"@irpa.or.tz>";
              const safeTitle=String(title||"Controlled document").replace(/[\r\n]+/g," ").slice(0,180);
              const safeName=String(name||"IRPA signer").replace(/[\r\n]+/g," ").slice(0,160);
              const subject=buildSignerInvitationSubject({title:safeTitle,position,positionCount,name:safeName});
              let lastStage="BUILD_MESSAGE",lastCategory="UNKNOWN",result=null,failure=null;
              const captureStage=async(stage,outcome,category,metadata={})=>{
                lastStage=String(stage||lastStage);
                if(category)lastCategory=String(category);
                try{await onStage?.(stage,outcome,category,metadata);}catch{}
              };
              try{
                if(!recipient){const invalid=new Error("Invalid signer email address.");invalid.stageCode="BUILD_MESSAGE";throw invalid;}
                if(!emailLink){
                  result=await sendInvitationEmail({email:recipient,name,link,smtpSend:async ({to:target,text,html})=>smtpSend(env,{to:target,subject,text,html,fromName:"IRPA Digital Signing",messageId,onStage:captureStage}),logger:console});
                }else if(emailSigningModule==="v2"){
                  const safeOwner=String(ownerName||"IRPA Document Owner").replace(/[\r\n]+/g," ").slice(0,160);

                  const text="Dear "+safeName+",\n\n"+safeOwner+" has invited you to review and sign a controlled document in the IRPA Digital Board Governance System.\n\nDocument: "+safeTitle+"\nThis signing link has no time-based expiry. It is bound only to this document and your signer assignment. Opening it does not consume it. You may return later or continue on another device using the same link. A signing session may expire after inactivity, but the original invitation remains reusable until the envelope is completed or the owner revokes, replaces, or cancels it. After completion, the same link provides read-only access to the completed PDF.\n\nOpen your document: "+String(link||"")+"\n\nDo not forward this link. This link controls access to this signing assignment only; it does not independently verify legal identity or institutional authority. If you did not expect this invitation, contact IRPA Administration.";
                  const html="<p>Dear "+escapeMailHtml(safeName)+",</p><p>"+escapeMailHtml(safeOwner)+" has invited you to review and sign a controlled document in the IRPA Digital Board Governance System.</p><p><strong>Document:</strong> "+escapeMailHtml(safeTitle)+"</p><p>This signing link has no time-based expiry. It is bound only to this document and your signer assignment. Opening it does not consume it. You may return later or continue on another device using the same link. A signing session may expire after inactivity, but the original invitation remains reusable until the envelope is completed or the owner revokes, replaces, or cancels it. After completion, the same link provides read-only access to the completed PDF.</p><p><a href='"+escapeMailHtml(String(link||""))+"'>Open your document</a></p><p>Do not forward this link. This link controls access to this signing assignment only; it does not independently verify legal identity or institutional authority.</p><p>If you did not expect this invitation, contact IRPA Administration.</p>";
                  result=await sendInvitationWithRetry(()=>smtpSend(env,{to:recipient,subject,text,html,fromName:"IRPA Digital Signing",messageId,onStage:captureStage}),{logger:console});
                }else{
                  result=await sendEmailSigningInvitation({email:recipient,name,link,title,ownerName,expiresAt,onStage:captureStage,smtpSend:async ({to:target,text,html})=>smtpSend(env,{to:target,subject,text,html,fromName:"IRPA Digital Signing",messageId,onStage:captureStage}),logger:console});
                }
                lastStage="SUBMIT";
                if(lastCategory==="UNKNOWN")lastCategory="ACCEPTED";
              }catch(error){
                failure=error;
                lastStage=String(error?.stageCode||lastStage);
                lastCategory=String(error?.smtpReplyCategory||lastCategory);
              }
              try{await onAudit?.({messageId,smtpReplyCategory:lastCategory,stageCode:failure?lastStage:null});}catch(auditError){
                console.error("SIGNING_INVITATION_AUDIT_EMAIL_FAILED",{envelopeId:String(envelopeId||""),signerId:String(signerId||""),stageCode:lastStage,errorType:String(auditError?.name||"Error")});
              }
              if(failure)throw failure;
              return result;
            },
            sendCompletionEmail: async ({to,name,recipientRoles,title,fileName,completedAt,finalHash,bytes,onStage}) => {
              const safeTitle=String(title||"Completed signed document").replace(/[\r\n]+/g," ").slice(0,180);
              const safeName=String(name||"IRPA participant").slice(0,160);
              const roles=Array.isArray(recipientRoles)?recipientRoles.join(", "):"Signing participant";
              const subject="Completed signed document: "+safeTitle;
              const text="Dear "+safeName+",\n\nThe signing process for the following IRPA document is complete. The fully executed PDF is attached to this email.\n\nDocument: "+safeTitle+"\nYour role: "+roles+"\nCompleted: "+String(completedAt||"")+"\nSHA-256: "+String(finalHash||"")+"\n\nKeep this copy for your records. The authoritative execution record and audit trail remain protected in IRPA-DBGS.";
              const html="<p>Dear "+escapeMailHtml(safeName)+",</p><p>The signing process for the following IRPA document is complete. The fully executed PDF is attached to this email.</p><p><strong>Document:</strong> "+escapeMailHtml(safeTitle)+"<br><strong>Your role:</strong> "+escapeMailHtml(roles)+"<br><strong>Completed:</strong> "+escapeMailHtml(completedAt||"")+"</p><p><strong>SHA-256:</strong> "+escapeMailHtml(finalHash||"")+"</p><p>Keep this copy for your records. The authoritative execution record and audit trail remain protected in IRPA-DBGS.</p>";
              return smtpSend(env,{to,subject,text,html,attachments:[{filename:fileName,contentType:"application/pdf",bytes}],onStage});
            },
            smtpSelfCheck: async () => { const result=await smtpSend(env,{to:resolveSmtpConfiguration(env).from,subject:"IRPA DBGS SMTP self-check",text:"This is a controlled SMTP connectivity and delivery self-check for IRPA-DBGS.",html:"<p>This is a controlled SMTP connectivity and delivery self-check for IRPA-DBGS.</p>"}); return {ok:true,stageCode:"SUBMIT",providerResponseClass:String(result||"").slice(0,3)}; },
            resolveEmailLinkProfileUid: async (email, signerName) => {
              const normalized=String(email||"").trim().toLowerCase();
              const normalizedName=String(signerName||"").trim().toLowerCase();
              if(!normalized||!normalizedName)return null;
              const adminToken=await getFirestoreAdminAccessToken(env);
              const rows=await getFirestoreDocumentsByField(env,"signatureProfiles","email",normalized,adminToken);
              const active=(rows||[]).map(row=>({id:String(row.name||"").split("/").pop(),...(firestoreDocumentToPlain(row)||{})}))
                .filter(profile=>String(profile.email||"").trim().toLowerCase()===normalized&&String(profile.status||"").trim().toLowerCase()==="active"&&String(profile.displayName||profile.name||"").trim().toLowerCase()===normalizedName);
              // Never route a shared mailbox to another person's profile. Ambiguous or
              // unmatched names remain email-only and do not receive a profile copy.
              return active.length===1?String(active[0].uid||active[0].id):null;
            },
            verifyEmailSignerAuthority: (email,authorityRole) => verifyGatewayEmailSignerAuthority(env,email,authorityRole),
            logger: console,
            verifySigningAuthority: (user, manualAuthority) => verifyGatewaySigningAuthority(env, user, manualAuthority),
            driveHelpers: {getDriveAccessToken,driveFetch}
          });
          // Stamp operations share the signing Drive adapter but use the issued-document Firestore register.
          ctx.documentMeta=createFirestoreDocumentMeta({
            env,
            getFirestoreAdminAccessToken,
            getFirestoreDocument,
            updateFirestoreDocument,
            firestoreDocumentToPlain,
            fetchImpl:fetch
          });
          ctx.r2Storage=createR2StorageAdapter(env.DOCUMENTS_R2||env.DOCUMENTS_BUCKET);
          ctx.storageReferences=createStorageReference({drive:ctx.storage,r2:ctx.r2Storage});
          const emailRouteUrl = new URL(request.url);
          const emailToken = request.headers.get("x-signing-token") || "";
          const emailRouteJson = (payload,status=200) => json(payload,status,corsHeaders(request));
          if(request.method==="GET"&&emailRouteUrl.pathname==="/api/sign/email/open"){
            try{return emailRouteJson(await previewGatewayEmailSigning(ctx,emailToken),200);}
            catch(error){return emailRouteJson({ok:false,error:String(error?.message||"Invitation preview unavailable."),code:error?.code||"TOKEN_LOOKUP"},Number(error?.status||404));}
          }
          if(request.method==="POST"&&emailRouteUrl.pathname==="/api/sign/email/session"){
            try{return emailRouteJson(await openGatewayEmailSigning(ctx,emailToken,request.headers.get("cf-connecting-ip")||""),200);}
            catch(error){return emailRouteJson({ok:false,error:String(error?.message||"Signing session could not be opened."),code:error?.code||"SESSION_CREATE"},Number(error?.status||401));}
          }
          if(request.method==="GET"&&emailRouteUrl.pathname==="/api/sign/email/pdf"){
            try{
              const pdf=await getGatewaySigningPdf(ctx,emailToken,null);
              return new Response(pdf.bytes,{status:200,headers:{...corsHeaders(request),"content-type":"application/pdf","content-disposition":"inline","x-document-sha256":pdf.hash,"cache-control":"no-store","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox"}});
            }catch(error){return emailRouteJson({ok:false,error:String(error?.message||"Document preview unavailable."),code:error?.code||"PDF_PREVIEW"},Number(error?.status||404));}
          }
          const emailPathParts=emailRouteUrl.pathname.split("/");
          const validEnvelopeId=value=>/^[A-Za-z0-9_-]{3,64}$/.test(String(value||""));
          const validSignerId=value=>/^S\\d+$/.test(String(value||""));
          if(request.method==="POST"&&emailPathParts.length===7&&emailPathParts[1]==="api"&&emailPathParts[2]==="envelopes"&&validEnvelopeId(emailPathParts[3])&&emailPathParts[4]==="invitations"&&validSignerId(emailPathParts[5])&&emailPathParts[6]==="resend"){
            const user=await ctx.verifyUser(request).catch(()=>null);
            if(!user)return emailRouteJson({ok:false,error:"Authentication is required."},401);
            try{
              const result=await resendGatewayInvitation(ctx,user,emailPathParts[3],emailPathParts[5]);
              const current=await ctx.meta.get("envelopes",emailPathParts[3]);
              const signer=current?.signers?.find(item=>item.id===emailPathParts[5]);
              const masked=signer?.email?maskEmailForConfirmation(signer.email):"recipient";
              return emailRouteJson({...result,maskedRecipient:masked,confirmationText:"New link sent to "+masked+"...",expiresAtEAT:result.expiresAt?formatEmailLinkExpiryEAT(result.expiresAt):null},200);
            }catch(error){return emailRouteJson({ok:false,error:String(error?.message||"Invitation resend failed."),code:error?.code||"SUBMIT"},Number(error?.status||502));}
          }
          if(request.method==="POST"&&emailPathParts.length===6&&emailPathParts[1]==="api"&&emailPathParts[2]==="envelopes"&&validEnvelopeId(emailPathParts[3])&&emailPathParts[4]==="invitations"&&emailPathParts[5]==="resend-all"){
            const user=await ctx.verifyUser(request).catch(()=>null);
            if(!user)return emailRouteJson({ok:false,error:"Authentication is required."},401);
            try{return emailRouteJson(await resendAllGatewayUnsignedInvitations(ctx,user,emailPathParts[3]),200);}
            catch(error){return emailRouteJson({ok:false,error:String(error?.message||"Bulk resend failed."),code:error?.code||"SUBMIT"},Number(error?.status||502));}
          }
          if(request.method==="PATCH"&&emailPathParts.length===7&&emailPathParts[1]==="api"&&emailPathParts[2]==="envelopes"&&validEnvelopeId(emailPathParts[3])&&emailPathParts[4]==="invitations"&&validSignerId(emailPathParts[5])&&emailPathParts[6]==="contact"){
            const user=await ctx.verifyUser(request).catch(()=>null);
            if(!user)return emailRouteJson({ok:false,error:"Authentication is required."},401);
            try{
              const body=await request.json();
              return emailRouteJson(await updateGatewaySignerContact(ctx,user,emailPathParts[3],emailPathParts[5],body),200);
            }catch(error){return emailRouteJson({ok:false,error:String(error?.message||"Signer contact update failed."),code:error?.code||"CONTACT_UPDATE"},Number(error?.status||400));}
          }
          const response = await esignRoute(request,ctx);
          const headers = new Headers(response.headers);
          for (const [k,v] of Object.entries(corsHeaders(request))) headers.set(k,v);
          return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
        }
      }

      return json({ ok: false, error: "Not found." }, 404, corsHeaders(request));
    } catch (error) {
      console.error("Drive gateway error", error);

      const message = error?.message || "Drive gateway request failed.";
      if (["TOKEN_INVALID","PROFILE_LOOKUP_FAILED","NOT_ACTIVATED"].includes(error?.code)) {
        const status = Number(error.status) || (error.code === "NOT_ACTIVATED" ? 403 : error.code === "PROFILE_LOOKUP_FAILED" ? 503 : 401);
        return json({ok:false,code:error.code,requestId:error.requestId||crypto.randomUUID()},status,corsHeaders(request));
      }
      if (message === "Google Drive has not yet been authorized.") {
        return json({ok:false,code:"GOOGLE_DRIVE_NOT_AUTHORIZED",error:"Google Drive has not yet been authorized. An active IRPA administrator must complete Google Drive authorization in Settings before retrying this operation."},503,corsHeaders(request));
      }
      const isAuthError =
        message === "Firebase authentication is required." ||
        message.startsWith("Invalid Firebase ID token") ||
        message.startsWith("Invalid Firebase token") ||
        message === "Firebase token is expired." ||
        message === "Firebase token signing key not found.";

      return json({
        ok: false,
        error: message,
        ...(error?.googleStatus ? {googleStatus:error.googleStatus} : {}),
        ...(error?.googleMessage ? {googleMessage:error.googleMessage} : {})
      }, Number(error?.status || 0) || (isAuthError ? 401 : 500), corsHeaders(request));
    }
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runExternalFormReminders(env, (targetEnv, message) => smtpSend(targetEnv, message)));
    // Reuse the existing Worker scheduled trigger; do not add another cron expression.
    // The KCB module must be explicitly enabled before its reminder scan can run.
    if (env.KCB_BANK_TRANSFER_MODULE_ENABLED === "true") {
      ctx.waitUntil((async () => {
        try {
          const baseContext = await createFeatureModuleContext("kcb-bank-transfer", env);
          const restrictedContext = createRestrictedFeatureModuleContext("kcb-bank-transfer", baseContext);
          const result = await runKcbPaymentReminderSchedule(restrictedContext);
          console.log("KCB outstanding payment reminder scan completed", {
            batchesExamined: Number(result?.batchesExamined || 0),
            emailsAccepted: Number(result?.emailsAccepted || 0),
            emailFailures: Number(result?.emailFailures || 0)
          });
        } catch (error) {
          console.error("KCB outstanding payment reminder scan failed", {
            code: String(error?.code || "KCB_REMINDER_SCHEDULE_FAILED").slice(0, 80)
          });
        }
      })());
    }
  }
};

async function startOAuth(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const admin = await getFirestoreDocument(env, `adminProfiles/${claims.user_id}`, claims.token);
  if (!admin?.fields?.active?.booleanValue) {
    return json({ ok: false, error: "Administrator authorization is required." }, 403, corsHeaders(request));
  }

  const state = randomBase64Url(32);
  await env.DRIVE_KV.put(
    `oauth-state:${await sha256Hex(state)}`,
    JSON.stringify({
      uid: claims.user_id,
      email: claims.email || null,
      createdAt: Date.now(),
      expiresAt: Date.now() + OAUTH_STATE_TTL * 1000
    }),
    { expirationTtl: OAUTH_STATE_TTL }
  );

  const redirectUri = `${new URL(request.url).origin}/oauth/callback`;
  const params = buildGoogleDriveAuthorizationParams({
    clientId: env.GOOGLE_DRIVE_CLIENT_ID,
    redirectUri,
    scope: DRIVE_SCOPE,
    state
  });

  return json({
    ok: true,
    authorizationUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  }, 200, corsHeaders(request));
}

async function oauthCallback(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");

  if (error) return html("IRPA Google Drive authorization was cancelled or denied. You may close this window.");
  if (!code || !state) return html("Missing Google OAuth authorization response.");

  const stateKey = `oauth-state:${await sha256Hex(state)}`;
  const stateRecord = await env.DRIVE_KV.get(stateKey, "json");
  if (!stateRecord || Date.now() > Number(stateRecord.expiresAt || 0)) {
    return html("This one-time authorization request is invalid or has expired. Start authorization again.");
  }
  await env.DRIVE_KV.delete(stateKey);

  const redirectUri = `${url.origin}/oauth/callback`;
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_DRIVE_CLIENT_ID,
      client_secret: env.GOOGLE_DRIVE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code"
    })
  });

  const tokens = await tokenResponse.json();
  if (!tokenResponse.ok || !tokens.access_token) {
    throw new Error(tokens.error_description || "Google OAuth token exchange failed.");
  }

  const about = await driveFetch(env, tokens.access_token, "/drive/v3/about?fields=user(emailAddress,displayName)");
  const email = String(about?.user?.emailAddress || "").toLowerCase();
  if (email !== getAuthorizedDriveEmail(env).toLowerCase()) {
    return html(`Authorization rejected. The Google account must be ${getAuthorizedDriveEmail(env)}.`);
  }
  if (!tokens.refresh_token) {
    return html("Google did not return a refresh token. Start authorization again with consent.");
  }

  const encrypted = await encryptText(tokens.refresh_token, env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY);
  await env.DRIVE_KV.put("google-drive-refresh-token", JSON.stringify({
    version: 1,
    authorizedEmail: getAuthorizedDriveEmail(env),
    encrypted,
    authorizedByUid: stateRecord.uid,
    authorizedByEmail: stateRecord.email || null,
    authorizedAt: new Date().toISOString()
  }));

  return html("IRPA Google Drive authorization completed successfully. The refresh token has been stored securely. You may close this window.");
}

async function upload(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const data = await request.json();
  const fileName = cleanName(data.fileName || "IRPA-document");
  const contentType = String(data.contentType || "application/pdf").toLowerCase();
  const fileSize = Number(data.fileSize || 0);
  const base64 = String(data.base64 || "");
  const purpose = cleanName(data.purpose || "Controlled Documents");
  if (purpose === "Communication Media" && !(await authorizeCommunicationMediaDownload(env, claims))) {
    return json({ ok:false, error:"Your registered IRPA role does not permit communications media uploads." },403,corsHeaders(request));
  }
  const requestedFolderId = String(data.folderId || "").trim();
  const ownerUid = String(data.ownerUid || claims.user_id).trim();
  const signatureDocumentId = cleanId(data.documentId || "");
  const signatureEnvelopeId = cleanId(data.envelopeId || "");
  const signatureSignerUid = cleanId(data.signerUid || "");

  if (purpose === "Communication Media" && !requestedFolderId) {
    return json({ok:false,error:"Provision the IRPA Communication and Media Archive before uploading media."},400,corsHeaders(request));
  }

  if (purpose === "Signed Documents Archive") {
    if (!requestedFolderId || !signatureDocumentId || !signatureEnvelopeId || !signatureSignerUid) {
      return json({ ok:false, error:"Signed-document uploads require a document, envelope and authenticated signer identity." },400,corsHeaders(request));
    }
    if (signatureSignerUid !== claims.user_id) {
      return json({ ok:false, error:"A signed document may only be uploaded by the authenticated assigned signer." },403,corsHeaders(request));
    }
    const envelope = await getFirestoreDocument(env, "signatureEnvelopes/" + signatureEnvelopeId, await getFirestoreAdminAccessToken(env));
    if (!envelope) return json({ ok:false, error:"The signing envelope was not found." },404,corsHeaders(request));
    const envelopeFields = envelope.fields || {};
    const allowed = canUploadSignedDocument({
      authenticatedUid: claims.user_id,
      signerUid: signatureSignerUid,
      documentId: signatureDocumentId,
      envelopeDocumentId: envelopeFields.documentId?.stringValue || "",
      envelopeParticipantUids: firestoreStringArray(envelopeFields.participantUids),
      actionUids: firestoreStringArray(envelopeFields.actionUids),
      signingMode: envelopeFields.signingMode?.stringValue || "Sequential",
      currentSignerUid: envelopeFields.currentSignerUid?.stringValue || null,
    });
    if (!allowed) return json({ ok:false, error:"The authenticated account is not the current assigned action signer for this document." },403,corsHeaders(request));
  }

  if (purpose === "Signature Profile") {
    if (ownerUid !== claims.user_id) {
      return json({ ok: false, error: "A signature profile may only be uploaded by its owner." }, 403, corsHeaders(request));
    }
    const { memberRecord, employeeRecord } = await getInstitutionalProfileForUser(env, claims, claims.token);
    const adminRecord = await getFirestoreDocument(env, `adminProfiles/${claims.user_id}`, claims.token);
    if (!memberRecord && !employeeRecord && !adminRecord?.fields?.active?.booleanValue) {
      return json({ ok: false, error: "A registered IRPA member or employee profile is required before a Signature Profile asset can be uploaded." }, 403, corsHeaders(request));
    }
    if (!requestedFolderId) {
      return json({ ok: false, error: "A member signature folder is required." }, 400, corsHeaders(request));
    }
  } else if (purpose === "Meeting Products") {
    if (!requestedFolderId || !data.meetingId || !data.meetingCategory) return json({ok:false,error:"Meeting ID, category and authorised archive folder are required."},400,corsHeaders(request));
    try { await authorizeMeetingArchiveUser(env, claims, String(data.meetingId), String(data.meetingCategory).toUpperCase()); }
    catch (error) { return json({ok:false,error:error.message||"Meeting archive access denied."},403,corsHeaders(request)); }
  } else if (purpose === "Signed Documents Archive" || purpose === "Documents Portal" || purpose === "Controlled Documents" || purpose === "Communication Media" || purpose === "IRPA Personnel Archive") {
    if (!requestedFolderId) return json({ ok:false, error:"A controlled document archive folder is required." },400,corsHeaders(request));
  } else if (requestedFolderId || data.ownerUid) {
    return json({ ok: false, error: "Folder parameters are restricted to authorized IRPA archive uploads." }, 400, corsHeaders(request));
  }

  if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
    return json({ ok: false, error: "This document format is not supported. Use PDF, Word, Excel, PowerPoint, OpenDocument, text/CSV, or supported image formats." }, 400, corsHeaders(request));
  }
  const maxUploadBytes = purpose === "Meeting Products" ? 60 * 1024 * 1024 : purpose === "Communication Media" ? 25 * 1024 * 1024 : MAX_BYTES;
  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > maxUploadBytes) {
    return json({ ok: false, error: purpose === "Meeting Products" ? "Meeting products must not exceed 60 MB per file in this upload workflow." : "Uploaded files must not exceed 10 MB." }, 400, corsHeaders(request));
  }

  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  if (bytes.length !== fileSize) {
    return json({ ok: false, error: "Uploaded PDF size could not be verified." }, 400, corsHeaders(request));
  }

  const accessToken = await getDriveAccessToken(env);
  const rootId = await findOrCreateFolder(env, accessToken, getDriveRootFolderName(env));
  let purposeId;
  if (purpose === "Signature Profile" || purpose === "Signed Documents Archive" || purpose === "Documents Portal" || purpose === "Controlled Documents" || purpose === "Meeting Products" || purpose === "Communication Media" || purpose === "IRPA Personnel Archive") {
    const folderMeta = await driveFetch(env, accessToken, `/drive/v3/files/${encodeURIComponent(requestedFolderId)}?fields=id,name,mimeType,description,trashed`);
    const folderDescription = parseDescription(folderMeta.description);
    if (folderMeta.mimeType !== "application/vnd.google-apps.folder" || folderMeta.trashed) {
      return json({ ok: false, error: "The requested IRPA archive folder is invalid." }, 409, corsHeaders(request));
    }
    if (purpose === "IRPA Personnel Archive") {
      const recordType=String(folderDescription.recordType||"").trim().toUpperCase();
      const recordId=String(folderDescription.recordId||"").trim();
      const subjectUid=String(folderDescription.subjectUid||"").trim();
      const authz=await authorizePersonnelArchiveManager(env,claims,recordType,recordId,subjectUid,String(folderDescription.subjectEmail||""));
      if(!authz.allowed||folderDescription.irpaPersonnelArchive!==true||folderDescription.purpose!=="IRPA Administrative Personnel Archive"||folderDescription.profileOwnerSharing!==false||ownerUid!==subjectUid){
        return json({ok:false,error:authz.reason||"The requested folder is not an authorised restricted personnel archive."},403,corsHeaders(request));
      }
    }
    if (purpose === "Communication Media" && (folderDescription.irpaCommunicationMediaArchive !== true || folderDescription.purpose !== "IRPA Communication and Media Archive")) {
      return json({ok:false,error:"The requested folder is not the authorised IRPA Communication and Media Archive."},403,corsHeaders(request));
    }
    if (purpose === "Signature Profile") {
      const isProfileRoot = folderDescription.irpaGovernanceSignatureFolder === true;
      const isCompletedArchive = folderDescription.irpaGovernanceSignatureProfileArchive === true;
      if ((!isProfileRoot && !isCompletedArchive) || folderDescription.ownerUid !== claims.user_id) {
        return json({ ok: false, error: "The requested signature archive does not belong to the authenticated member." }, 403, corsHeaders(request));
      }
    }
    if ((purpose === "Signed Documents Archive" || purpose === "Documents Portal" || purpose === "Controlled Documents") && folderDescription.irpaGovernanceArchive !== true) {
      return json({ ok: false, error: "The requested folder is not an IRPA controlled-document archive folder." }, 403, corsHeaders(request));
    }
    if (purpose === "Signed Documents Archive" && String(folderDescription.documentId || "") !== signatureDocumentId) {
      return json({ ok:false, error:"The requested signed-document archive does not match the signing document." },403,corsHeaders(request));
    }
    if (purpose === "Meeting Products" && (folderDescription.irpaGovernanceArchive !== true || folderDescription.purpose !== "IRPA Meeting Category Archive" || String(folderDescription.meetingCategory || "").toUpperCase() !== String(data.meetingCategory || "").toUpperCase())) {
      return json({ok:false,error:"The requested folder is not the authorised archive for this meeting category."},403,corsHeaders(request));
    }
    purposeId = requestedFolderId;
  } else {
    const documentsId = await findOrCreateFolder(env, accessToken, "Controlled Documents", rootId);
    purposeId = await findOrCreateFolder(env, accessToken, purpose, documentsId);
  }

  const metadata = {
    name: fileName,
    parents: [purposeId],
    mimeType: contentType,
    description: JSON.stringify({
      irpaGovernance: true,
      uploadedByUid: claims.user_id,
      purpose,
      ownerUid,
      documentId: purpose === "Signed Documents Archive" ? signatureDocumentId : null,
      envelopeId: purpose === "Signed Documents Archive" ? signatureEnvelopeId : null,
      signerUid: purpose === "Signed Documents Archive" ? signatureSignerUid : null,
      driveFolderId: purpose === "Signature Profile" ? purposeId : null
    })
  };

  const boundary = `irpa-${crypto.randomUUID()}`;
  const body = buildMultipartBody(boundary, metadata, bytes, contentType);
  const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,createdTime,parents", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": `multipart/related; boundary=${boundary}`
    },
    body
  });

  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message || "Google Drive upload failed.");

  return json({
    ok: true,
    fileId: result.id,
    fileName: result.name,
    fileSize: Number(result.size || fileSize),
    webViewLink: result.webViewLink || `https://drive.google.com/file/d/${result.id}/view`,
    uploadedByUid: claims.user_id,
    storageProvider: "Google Drive"
  }, 200, corsHeaders(request));
}

let firebaseAuthAdminTokenCache = { token: "", expiresAt: 0 };

async function getFirebaseAuthAdminAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (firebaseAuthAdminTokenCache.token && firebaseAuthAdminTokenCache.expiresAt > now + 60) return firebaseAuthAdminTokenCache.token;
  let serviceAccount;
  try { const storedCredential = env.FIREBASE_SERVICE_ACCOUNT && typeof env.FIREBASE_SERVICE_ACCOUNT.get === "function"
      ? await env.FIREBASE_SERVICE_ACCOUNT.get()
      : env.FIREBASE_SERVICE_ACCOUNT_JSON;
    serviceAccount = JSON.parse(typeof storedCredential === "string" ? storedCredential : ""); }
  catch { throw new Error("Firebase Authentication service identity is not configured correctly."); }
  if (serviceAccount.project_id !== getFirebaseProjectId(env) || typeof serviceAccount.client_email !== "string" || !serviceAccount.client_email.endsWith(".iam.gserviceaccount.com") || typeof serviceAccount.private_key !== "string") {
    throw new Error("Firebase Authentication service identity is invalid for this Firebase project.");
  }
  const claims = { iss: serviceAccount.client_email, scope: "https://www.googleapis.com/auth/identitytoolkit", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 };
  const unsigned = base64UrlEncodeText(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + base64UrlEncodeText(JSON.stringify(claims));
  const key = await crypto.subtle.importKey("pkcs8", pemPrivateKeyBytes(serviceAccount.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + base64UrlEncodeBytes(new Uint8Array(signature)) }) });
  const result = await response.json();
  if (!response.ok || typeof result.access_token !== "string") { firebaseAuthAdminTokenCache = { token: "", expiresAt: 0 }; throw new Error("Firebase Authentication service identity could not obtain an Identity Toolkit access token."); }
  firebaseAuthAdminTokenCache = { token: result.access_token, expiresAt: now + Math.min(Number(result.expires_in) || 3600, 3600) };
  return firebaseAuthAdminTokenCache.token;
}

async function getFirebaseAuthUserByUid(env, uid) {
  const normalizedUid = String(uid || "").trim();
  if (!normalizedUid) return null;
  const token = await getFirebaseAuthAdminAccessToken(env);
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(getFirebaseProjectId(env))}/accounts:lookup`,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ localId: [normalizedUid] })
    }
  );
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error("Firebase account status could not be verified.");
    error.status = 503;
    error.code = "STAMP_AUTH_STATUS_UNAVAILABLE";
    throw error;
  }
  const account = (Array.isArray(payload.users) ? payload.users : [])
    .find(item => String(item.localId || "") === normalizedUid);
  if (!account) return null;
  return {
    uid: String(account.localId),
    email: String(account.email || "").trim().toLowerCase(),
    disabled: account.disabled === true,
    emailVerified: account.emailVerified === true
  };
}

async function listFirebaseAuthUsers(env, token) {
  const users = [];
  let pageToken = "";
  do {
    const url = new URL(`https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(getFirebaseProjectId(env))}/accounts:batchGet`);
    url.searchParams.set("maxResults", "1000");
    if (pageToken) url.searchParams.set("nextPageToken", pageToken);
    const response = await fetch(url.toString(), { headers: { Authorization: "Bearer " + token } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("Firebase Authentication account listing failed: HTTP " + response.status + " " + String(body?.error?.message || ""));
    users.push(...(Array.isArray(body.users) ? body.users : []));
    pageToken = String(body.nextPageToken || "");
  } while (pageToken);
  return users;
}

async function getFirestoreCollectionDocuments(env, collectionName, token) {
  const response = await fetch(`https://firestore.googleapis.com/v1/projects/${getFirebaseProjectId(env)}/databases/(default)/documents:runQuery`, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: collectionName }] } })
  });
  if (!response.ok) throw new Error("Firestore " + collectionName + " register read failed: HTTP " + response.status);
  return (await response.json()).filter(row => row.document).map(row => row.document);
}

async function updateSignerAuthorityRoute(request, env) {
  let step = "Firebase authentication";
  try {
    const claims = await authenticateFirebaseRequest(request, env);
    const uid = String(claims.user_id || "");
    const email = String(claims.email || "").trim().toLowerCase();
    if (!uid) return json({ ok: false, step, error: "Authentication is required." }, 401, corsHeaders(request));
    step = "Validate signing authority request";
    const body = await request.json();
    const requestedRole = String(body.authorityRole || "").trim();
    const requestedDepartment = String(body.authorityDepartment || "").trim();
    const requestedUnit = String(body.authorityUnit || "").trim();
    const authorityStatus = String(body.authorityStatus || "Current").trim();
    const authorityReference = String(body.authorityReference || "").trim();
    const authorityEffectiveAt = String(body.authorityEffectiveAt || "").trim() || null;
    const authorityExpiresAt = String(body.authorityExpiresAt || "").trim() || null;
    if (!requestedRole) return json({ ok: false, step, error: "Select the current signing authority before saving." }, 400, corsHeaders(request));
    if (!["Current", "Pending Verification", "Expired", "Not yet assigned"].includes(authorityStatus)) return json({ ok: false, step, error: "Select a valid signing authority status." }, 400, corsHeaders(request));
    if (authorityEffectiveAt && authorityExpiresAt && authorityExpiresAt < authorityEffectiveAt) return json({ ok: false, step, error: "Authority expiry date cannot be earlier than the effective date." }, 400, corsHeaders(request));

    step = "Read active Member and Employee authority registers";
    const token = await getFirestoreAdminAccessToken(env);
    const records = [];
    for (const collectionName of ["members", "employees"]) {
      const direct = await getFirestoreDocument(env, collectionName + "/" + uid, token);
      const candidates = direct ? [direct] : await getFirestoreDocumentsByField(env, collectionName, "uid", uid, token, 10);
      for (const doc of candidates) {
        const record = firestoreDocumentToPlain(doc) || {};
        const recordId = String(doc.name || "").split("/").pop();
        const ownerUid = String(record.uid || record.authUid || record.userUid || recordId || "").trim();
        if (ownerUid === uid) records.push({ id: recordId, ...record, sourceCollection: collectionName });
      }
    }
    const activeRecords = [...new Map(records.map(record => [record.sourceCollection + ":" + record.id, record])).values()]
      .filter(record => String(record.status || record.employmentStatus || "Active").trim().toLowerCase() !== "inactive");
    if (!activeRecords.length) return json({ ok: false, step, error: "No active IRPA Member or Employee register entry was found for this account." }, 403, corsHeaders(request));
    const valuesFor = record => [record.role, record.boardPosition, record.unit, record.unitName,
      ...(Array.isArray(record.roles) ? record.roles : []),
      ...(Array.isArray(record.assignedRoles) ? record.assignedRoles : []),
      ...(Array.isArray(record.selectedRoles) ? record.selectedRoles : []),
      ...(Array.isArray(record.roleAssignments) ? record.roleAssignments : [])
    ].flatMap(value => String(value || "").split(",").map(value => value.trim()).filter(Boolean));
    if (!activeRecords.flatMap(valuesFor).includes(requestedRole)) return json({ ok: false, step, error: "The selected signing authority is not registered to this IRPA member/employee account." }, 403, corsHeaders(request));
    const matchingRecords = activeRecords.filter(record => {
      if (!valuesFor(record).includes(requestedRole)) return false;
      if (requestedDepartment && String(record.department || "").trim() !== requestedDepartment) return false;
      if (requestedUnit) {
        const recordUnit = String(record.unit || record.unitName || "").trim() || requestedDepartment;
        if (recordUnit !== requestedUnit) return false;
      }
      return true;
    });
    if (!matchingRecords.length) return json({ ok: false, step, error: "The selected department, unit and signing authority do not match an active IRPA register entry for this account." }, 403, corsHeaders(request));
    const source = matchingRecords[0];
    const authorityDepartment = String(source.department || "").trim();
    const authorityUnit = String(source.unit || source.unitName || "").trim() || authorityDepartment;

    step = "Verify existing Signer Identity";
    const identityDoc = await getFirestoreDocument(env, "signerIdentities/" + cleanId(uid), token);
    if (!identityDoc?.fields) return json({ ok: false, step, error: "Signer Identity record is not available. Restore the Signer Identity link before updating signing authority." }, 412, corsHeaders(request));
    const now = new Date().toISOString();
    step = "Save signing authority";
    await updateFirestoreDocument(env, "signerIdentities/" + cleanId(uid), token, {
      authorityRole: { stringValue: requestedRole },
      authorityStatus: { stringValue: authorityStatus },
      authorityReference: { stringValue: authorityReference },
      authorityEffectiveAt: authorityEffectiveAt ? { stringValue: authorityEffectiveAt } : { nullValue: null },
      authorityExpiresAt: authorityExpiresAt ? { stringValue: authorityExpiresAt } : { nullValue: null },
      authorityDepartment: { stringValue: authorityDepartment },
      authorityUnit: { stringValue: authorityUnit },
      authoritySourceCollection: { stringValue: source.sourceCollection },
      authoritySourceRecordId: { stringValue: source.id },
      authorityUpdatedAt: { timestampValue: now },
      updatedAt: { timestampValue: now }
    }, ["authorityRole", "authorityStatus", "authorityReference", "authorityEffectiveAt", "authorityExpiresAt", "authorityDepartment", "authorityUnit", "authoritySourceCollection", "authoritySourceRecordId", "authorityUpdatedAt", "updatedAt"]);
    step = "Write signing authority audit";
    const auditId = "signer-authority-" + Date.now() + "-" + crypto.randomUUID().slice(0, 8);
    await updateFirestoreDocument(env, "audit/" + auditId, token, {
      action: { stringValue: "UPDATE_SIGNER_AUTHORITY" },
      collection: { stringValue: "signerIdentities" },
      recordId: { stringValue: uid },
      details: { mapValue: { fields: {
        authorityRole: { stringValue: requestedRole }, authorityStatus: { stringValue: authorityStatus },
        authorityDepartment: { stringValue: authorityDepartment }, authorityUnit: { stringValue: authorityUnit },
        authoritySourceCollection: { stringValue: source.sourceCollection }, authoritySourceRecordId: { stringValue: source.id }
      } } },
      actorUid: { stringValue: uid },
      actorEmail: { stringValue: email || String(identityDoc.fields.email?.stringValue || "") },
      createdAt: { timestampValue: now }
    }, ["action", "collection", "recordId", "details", "actorUid", "actorEmail", "createdAt"]);
    return json({ ok: true, uid, authorityRole: requestedRole, authorityStatus, authorityReference, authorityEffectiveAt, authorityExpiresAt, authorityDepartment, authorityUnit, authoritySourceCollection: source.sourceCollection, authoritySourceRecordId: source.id, auditId }, 200, corsHeaders(request));
  } catch (error) {
    console.error("Signing authority update failed", { step, error: String(error?.message || error) });
    return json({ ok: false, step, error: String(error?.message || "Signing authority update failed.") }, Number(error?.status || 0) || 500, corsHeaders(request));
  }
}

async function reconcileRegisteredIdentityUidsRoute(request, env) {
  let step = "Firebase authentication";
  try {
    const claims = await authenticateFirebaseRequest(request, env);
    step = "Administrator authorization";
    const firestoreToken = await getFirestoreAdminAccessToken(env);
    const profile = await getFirestoreDocument(env, "adminProfiles/" + claims.user_id, firestoreToken);
    const email = String(claims.email || "").trim().toLowerCase();
    const adminAllowed = email === "irpa2412@gmail.com" || (profile?.fields?.active?.booleanValue === true && profile?.fields?.role?.stringValue === "Administrator");
    const authorization = authorizeIdentityReconciliation({ authenticated: Boolean(claims.user_id), adminAllowed });
    if (!authorization.allowed) return json({ ok: false, step, error: authorization.error }, authorization.status, corsHeaders(request));
    const requestBody = await request.json().catch(() => ({}));
    const dryRun = requestBody?.dryRun === true;

    step = "List existing Firebase Authentication accounts";
    const authToken = await getFirebaseAuthAdminAccessToken(env);
    const authUsers = await listFirebaseAuthUsers(env, authToken);
    step = "Read Member and Employee registers";
    const collections = ["members", "employees"];
    const docsByCollection = await Promise.all(collections.map(name => getFirestoreCollectionDocuments(env, name, firestoreToken)));
    const authUsersForPolicy = authUsers.map(user => ({ uid: String(user.localId || user.uid || ""), email: String(user.email || "") }));
    const registeredRecords = docsByCollection.flatMap((documents, index) => documents.map(document => {
      const id = String(document.name || "").split("/").pop();
      const data = firestoreDocumentToPlain(document) || {};
      return { id, collection: collections[index], email: String(data.email || "").trim().toLowerCase(), name: String(data.name || data.fullName || ""), phone: String(data.phone || data.mobile || data.telephone || ""), uid: String(data.uid || "").trim() };
    }));
    const results = [];
    for (let i = 0; i < collections.length; i++) {
      const collectionName = collections[i];
      for (const document of docsByCollection[i]) {
        const recordId = String(document.name || "").split("/").pop();
        const data = firestoreDocumentToPlain(document) || {};
        const line = { collection: collectionName, recordId, name: String(data.name || ""), email: String(data.email || "").trim().toLowerCase(), existingUid: String(data.uid || "").trim(), uid: null, status: "unresolved", reason: "" };
        try {
          const decision = classifyRegisteredIdentityRecord({ email: line.email, existingUid: line.existingUid, authUsers: authUsersForPolicy, registeredRecords, recordId, collectionName, recordName: String(data.name || data.fullName || ""), recordPhone: String(data.phone || data.mobile || data.telephone || "") });
          line.status = decision.status;
          line.reason = decision.reason;
          line.uid = decision.uid || line.existingUid || null;
          if (decision.status === "assigned" && dryRun) {
            line.reason += " Dry run only: no UID or audit writes were performed.";
          } else if (decision.status === "assigned") {
            step = "Write UID for " + collectionName + "/" + recordId;
            await updateFirestoreDocument(env, collectionName + "/" + cleanId(recordId), firestoreToken, {
              uid: { stringValue: decision.uid },
              uidAssignedAt: { timestampValue: new Date().toISOString() },
              uidAssignedByUid: { stringValue: claims.user_id },
              uidAssignedByEmail: { stringValue: email || String(profile?.fields?.email?.stringValue || "") },
              uidAssignmentMethod: { stringValue: "ADMIN_RECONCILIATION_EXACT_EMAIL_MATCH" }
            }, ["uid", "uidAssignedAt", "uidAssignedByUid", "uidAssignedByEmail", "uidAssignmentMethod"]);
          }
        } catch (error) {
          line.status = "error";
          line.reason = "Step " + step + " failed: " + String(error?.message || error);
        }
        results.push(line);
      }
    }
    step = "Read staff payroll and payment register";
    const paymentDocs = await getFirestoreCollectionDocuments(env, "staffPaymentRequests", firestoreToken);
    step = "Read reconciled Employee register for payroll links";
    const reconciledEmployeeDocs = await getFirestoreCollectionDocuments(env, "employees", firestoreToken);
    const employeeRecords = reconciledEmployeeDocs.map(document => {
      const id = String(document.name || "").split("/").pop();
      return { id, ...(firestoreDocumentToPlain(document) || {}) };
    });
    const paymentResults = [];
    for (const document of paymentDocs) {
      const recordId = String(document.name || "").split("/").pop();
      const data = firestoreDocumentToPlain(document) || {};
      const existingUid = String(data.employeeUid || "").trim();
      const line = { collection: "staffPaymentRequests", recordId, employeeName: String(data.employeeName || ""), employeeEmail: String(data.employeeEmail || data.email || "").trim().toLowerCase(), employeeNumber: String(data.employeeNumber || data.employmentNumber || "").trim(), existingUid, uid: null, status: "unresolved", reason: "" };
      try {
        const decision = classifyStaffPaymentIdentity({
          employeeUid: existingUid,
          employeeEmail: line.employeeEmail,
          employeeNumber: line.employeeNumber,
          employees: employeeRecords
        });
        line.status = decision.status;
        line.reason = decision.reason;
        line.uid = decision.uid || existingUid || null;
        if (decision.status === "assigned" && dryRun) {
          line.reason += " Dry run only: no UID or audit writes were performed.";
        } else if (decision.status === "assigned") {
          step = "Write employee UID for staff payment " + recordId;
          const employee = decision.employee || {};
          const currentInvolved = Array.isArray(data.involvedUids) ? data.involvedUids.map(value => String(value || "").trim()).filter(Boolean) : [];
          const involvedUids = [...new Set([...currentInvolved, decision.uid])];
          await updateFirestoreDocument(env, "staffPaymentRequests/" + cleanId(recordId), firestoreToken, {
            employeeUid: { stringValue: decision.uid },
            employeeEmail: { stringValue: String(employee.email || line.employeeEmail).trim().toLowerCase() },
            employeeNumber: { stringValue: String(employee.employeeNumber || employee.employmentNumber || line.employeeNumber).trim() },
            involvedUids: { arrayValue: { values: involvedUids.map(value => ({ stringValue: value })) } },
            employeeUidReconciledAt: { timestampValue: new Date().toISOString() },
            employeeUidReconciledByUid: { stringValue: claims.user_id },
            employeeUidReconciliationMethod: { stringValue: "EXACT_REGISTER_EMAIL_OR_EMPLOYMENT_NUMBER_MATCH" }
          }, ["employeeUid", "employeeEmail", "employeeNumber", "involvedUids", "employeeUidReconciledAt", "employeeUidReconciledByUid", "employeeUidReconciliationMethod"]);
        }
      } catch (error) {
        line.status = "error";
        line.reason = "Step " + step + " failed: " + String(error?.message || error);
      }
      paymentResults.push(line);
    }
    const summary = summarizeIdentityReconciliation(results);
    const paymentSummary = summarizeIdentityReconciliation(paymentResults);
    if (dryRun) {
      return json({ ok: true, dryRun: true, results, paymentResults, summary, paymentSummary, authUsers: authUsers.length, auditWritten: false, safety: { accountCreationPerformed: false, existingUidsOverwritten: false, exactEmailMatchOnly: true, exactEmployeeRegisterMatchOnly: true, writesPerformed: false } }, 200, corsHeaders(request));
    }
    step = "Write reconciliation audit";
    const auditId = "identity-reconcile-" + Date.now() + "-" + crypto.randomUUID().slice(0, 8);
    await updateFirestoreDocument(env, "audit/" + auditId, firestoreToken, {
      action: { stringValue: "REGISTERED_IDENTITY_UID_RECONCILIATION" },
      category: { stringValue: "SYSTEM_ADMINISTRATION" },
      description: { stringValue: "Administrator-controlled exact-email register UID reconciliation for Members, Employees and staff payment records. Existing UIDs are never overwritten and no Firebase accounts are created." },
      performedByUid: { stringValue: claims.user_id },
      performedByEmail: { stringValue: email || String(profile?.fields?.email?.stringValue || "") },
      authUsersScanned: { integerValue: String(authUsers.length) },
      summary: { mapValue: { fields: Object.fromEntries(Object.entries(summary).map(([key, value]) => [key, { integerValue: String(value) }])) } },
      paymentSummary: { mapValue: { fields: Object.fromEntries(Object.entries(paymentSummary).map(([key, value]) => [key, { integerValue: String(value) }])) } },
      results: { arrayValue: { values: results.map(item => ({ mapValue: { fields: Object.fromEntries(Object.entries(item).map(([key, value]) => [key, value == null ? { nullValue: null } : { stringValue: String(value) }])) } })) } },
      accountCreationPerformed: { booleanValue: false },
      existingUidsOverwritten: { booleanValue: false },
      createdAt: { timestampValue: new Date().toISOString() }
    }, ["action", "category", "description", "performedByUid", "performedByEmail", "authUsersScanned", "summary", "paymentSummary", "results", "accountCreationPerformed", "existingUidsOverwritten", "createdAt"]);
    return json({ ok: true, results, paymentResults, summary, paymentSummary, authUsers: authUsers.length, auditId, safety: { accountCreationPerformed: false, existingUidsOverwritten: false, exactEmailMatchOnly: true, exactEmployeeRegisterMatchOnly: true } }, 200, corsHeaders(request));
  } catch (error) {
    console.error("Registered identity UID reconciliation failed", { step, error: String(error?.message || error) });
    return json({ ok: false, step, error: String(error?.message || "Registered identity reconciliation failed.") }, Number(error?.status || 0) || 500, corsHeaders(request));
  }
}

async function actualDataAccessDiagnosticRoute(request, env) {
  let step = "Firebase authentication";
  try {
    if (request.method !== "GET") return json({ok:false,error:"Read-only diagnostic accepts GET only."},405,corsHeaders(request));
    const claims = await authenticateFirebaseRequest(request, env);
    step = "Read-only administrator authorization";
    const token = await getFirestoreAdminAccessToken(env);
    const profile = await getFirestoreDocument(env, "adminProfiles/" + claims.user_id, token);
    const email = String(claims.email || "").trim().toLowerCase();
    const adminAllowed = email === "irpa2412@gmail.com" || (profile?.fields?.active?.booleanValue === true && profile?.fields?.role?.stringValue === "Administrator");
    if (!adminAllowed) return json({ok:false,step,error:"Only an active IRPA Administrator may read this owner diagnostic."},403,corsHeaders(request));
    step = "Read actual-data setting";
    const setting = await getFirestoreDocument(env, "systemSettings/actualDataAccess", token);
    const fields = setting?.fields || {};
    return json({
      ok:true,
      exists:Boolean(setting),
      enabled:fields.enabled?.booleanValue===true,
      status:fields.status?.stringValue || null,
      finalTestsAttested:fields.finalTestsAttested?.booleanValue===true,
      readOnly:true,
      writesPerformed:false
    },200,corsHeaders(request));
  } catch (error) {
    console.error("Actual-data diagnostic failed",{step,message:String(error?.message||error).slice(0,200)});
    return json({ok:false,step,error:step+" failed: "+String(error?.message||error).slice(0,200)},Number(error?.status)||500,corsHeaders(request));
  }
}

async function actualDataAccessRoute(request, env) {
  let step = 'Firebase authentication';
  try {
    const claims = await authenticateFirebaseRequest(request, env);
    step = "token creation";
    let adminToken;
    try { adminToken = await getFirestoreAdminAccessToken(env); }
    catch (error) { error.diagnosticStep = String(error?.message || "").includes("obtain an access token") ? "token exchange" : "token creation"; throw error; }

    // The gate state is a read-only, non-sensitive operational setting. Every authenticated
    // member/employee must be able to read it so the portal entry gate can honour the
    // administrator's global OPEN/CLOSED decision. Only the administrator may mutate it.
    step = 'Read actual-data setting';
    const path = 'systemSettings/actualDataAccess';
    const previous = await getFirestoreDocument(env, path, adminToken);
    const fields = previous?.fields || {};
    if (request.method === 'GET') {
      return json({
        ok:true,
        enabled:fields.enabled?.booleanValue===true,
        status:fields.status?.stringValue || 'CLOSED',
        finalTestsAttested:fields.finalTestsAttested?.booleanValue===true,
        version:Number(fields.version?.integerValue || 0)
      },200,corsHeaders(request));
    }

    step = 'Administrator profile lookup';
    const profile = await getFirestoreDocument(env, 'adminProfiles/' + claims.user_id, adminToken);
    const email = String(claims.email || '').trim().toLowerCase();
    const adminAllowed = email === 'irpa2412@gmail.com' || (profile?.fields?.active?.booleanValue === true && profile?.fields?.role?.stringValue === 'Administrator');
    if (!adminAllowed) return json({ok:false,step,error:'Only an active IRPA Administrator may change actual-data access.'},403,corsHeaders(request));

    step = 'Validate request and attestation';
    const body = await request.json();
    const policy = evaluateActualDataAccessPolicy({adminAllowed,enabled:body.enabled,confirmation:body.confirmation});
    if (!policy.allowed) return json({ok:false,step,error:policy.error},policy.status,corsHeaders(request));
    const enabled = body.enabled;
    const version = Number(fields.version?.integerValue || 0) + 1;
    const now = new Date().toISOString();
    const emailValue = email || profile?.fields?.email?.stringValue || '';
    const nextFields = {enabled:{booleanValue:enabled},status:{stringValue:enabled?'OPEN':'CLOSED'},changedByUid:{stringValue:claims.user_id},changedByEmail:{stringValue:emailValue},changedAt:{timestampValue:now},version:{integerValue:String(version)},finalTestsAttested:{booleanValue:enabled},finalTestsAttestedByUid:enabled?{stringValue:claims.user_id}:{nullValue:null},finalTestsAttestedByEmail:enabled?{stringValue:emailValue}:{nullValue:null},finalTestsAttestedAt:enabled?{timestampValue:now}:{nullValue:null}};
    step = 'Commit actual-data setting and audit atomically';
    const auditId = 'actual-data-' + Date.now() + '-' + crypto.randomUUID().slice(0,12);
    const base = 'projects/' + getFirebaseProjectId(env) + '/databases/(default)/documents';
    const auditFields = {action:{stringValue:enabled?'ACTUAL_DATA_ACCESS_OPENED':'ACTUAL_DATA_ACCESS_CLOSED'},category:{stringValue:'SYSTEM_SECURITY'},description:{stringValue:enabled?'Administrator opened actual-data entry after attesting final system tests passed.':'Administrator closed actual-data entry.'},actorUid:{stringValue:claims.user_id},actorEmail:{stringValue:emailValue},previousStatus:{stringValue:fields.enabled?.booleanValue===true?'OPEN':'CLOSED'},newStatus:{stringValue:enabled?'OPEN':'CLOSED'},finalTestsAttested:{booleanValue:enabled},createdAt:{timestampValue:now}};
    const settingName = base + '/systemSettings/actualDataAccess';
    const auditName = base + '/audit/' + auditId;
    const writes = [
      {update:{name:settingName,fields:nextFields},updateMask:{fieldPaths:Object.keys(nextFields)}},
      {update:{name:auditName,fields:auditFields},currentDocument:{exists:false}}
    ];
    const commitResponse = await fetch('https://firestore.googleapis.com/v1/' + base + ':commit',{method:'POST',headers:{Authorization:'Bearer '+adminToken,'Content-Type':'application/json'},body:JSON.stringify({writes})});
    if (!commitResponse.ok) {
      const detail = await commitResponse.json().catch(()=>({}));
      throw new Error('Firestore atomic setting/audit commit returned HTTP ' + commitResponse.status + ': ' + String(detail?.error?.message||'no detail').slice(0,180));
    }
    return json({ok:true,enabled,status:enabled?'OPEN':'CLOSED',finalTestsAttested:enabled,version},200,corsHeaders(request));
  } catch (error) {
    console.error('Actual-data access route failed',{step,message:String(error?.message||error).slice(0,240)});
    return json({ok:false,step,error:step+' failed: '+String(error?.message||error).slice(0,240)},Number(error?.status)||500,corsHeaders(request));
  }
}

async function resolveSignatureOfficeContext(request,env,claims,officeStoreToken=null){
  const mappingAccessToken=officeStoreToken||await getFirestoreAdminAccessToken(env);
  const uid=String(claims?.user_id||"").trim();
  const sessionId=String(request.headers.get("x-irpa-access-session")||"").trim();
  const session=await readAccessAuthoritySession(env,uid,sessionId);
  if(!session?.authorityRole)throw Object.assign(new Error("Select a verified access authority before using office-owned signing."),{status:403,code:"ACCESS_AUTHORITY_REQUIRED"});
  const verification=await verifyGatewaySigningAuthority(env,{
    uid,email:claims?.email||"",token:claims?.token||"",emailVerified:claims?.emailVerified===true||claims?.firebaseClaims?.emailVerified===true,firebaseClaims:claims?.firebaseClaims||{}
  },session.authorityRole);
  const sourceCollection=String(verification.authoritySourceCollection||"");
  const sourceRecordId=String(verification.authoritySourceRecordId||"");
  const getMapping=async key=>{
    const raw=await getFirestoreDocument(env,"accessProfileIdentities/"+key,mappingAccessToken);
    return raw?firestoreDocumentToPlain(raw):null;
  };
  const createMapping=async(key,value)=>{
    const url="https://firestore.googleapis.com/v1/projects/"+getFirebaseProjectId(env)+"/databases/(default)/documents/accessProfileIdentities?documentId="+encodeURIComponent(key);
    const response=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+mappingAccessToken,"Content-Type":"application/json"},body:JSON.stringify({fields:signatureDraftFirestoreValue(value).mapValue.fields})});
    if(response.status===409)throw Object.assign(new Error("The office profile mapping already exists."),{code:"ALREADY_EXISTS"});
    if(!response.ok)throw Object.assign(new Error("The office profile mapping could not be persisted."),{status:503,code:"OFFICE_PROFILE_MAPPING_WRITE_FAILED"});
  };
  const officeProfileId=await resolveOfficeProfileId({sourceCollection,sourceRecordId,getMapping,createMapping});
  const folderPath="profileDriveFolders/"+officeProfileId;
  const folderRaw=await getFirestoreDocument(env,folderPath,mappingAccessToken);
  const folder=folderRaw?firestoreDocumentToPlain(folderRaw):null;
  let ownerProfileFolderId=String(folder?.driveFolderId||"").trim();
  if(folderRaw&&!ownerProfileFolderId)throw Object.assign(new Error("The saved office profile folder mapping is incomplete; it was not overwritten."),{status:409,code:"OFFICE_PROFILE_FOLDER_MAPPING_INVALID"});
  if(!ownerProfileFolderId){
    const driveToken=await getDriveAccessToken(env);
    const governanceRootId=await findOrCreateFolder(env,driveToken,getDriveRootFolderName(env));
    const officeProfilesRootId=await findOrCreateFolder(env,driveToken,"Office Profiles",governanceRootId,{
      irpaGovernanceFolder:true,purpose:"Institutional Office Profile Archives"
    });
    const folderName="IRPA-OFFICE-"+officeProfileId;
    const createdFolderId=await findOrCreateFolder(env,driveToken,folderName,officeProfilesRootId,{
      irpaGovernanceOfficeProfile:true,officeProfileId,sourceCollection,sourceRecordId,
      authorityRole:session.authorityRole,purpose:"Institutional Office Document Archive"
    });
    const folderRecord={
      profileId:officeProfileId,driveFolderId:createdFolderId,folderName,
      parentFolderId:officeProfilesRootId,sourceCollection,sourceRecordId,
      authorityRole:session.authorityRole,purpose:"Institutional Office Document Archive",
      createdAt:new Date().toISOString()
    };
    const folderUrl="https://firestore.googleapis.com/v1/projects/"+getFirebaseProjectId(env)+"/databases/(default)/documents/profileDriveFolders?documentId="+encodeURIComponent(officeProfileId);
    const folderResponse=await fetch(folderUrl,{method:"POST",headers:{Authorization:"Bearer "+mappingAccessToken,"Content-Type":"application/json"},body:JSON.stringify({fields:signatureDraftFirestoreValue(folderRecord).mapValue.fields})});
    if(folderResponse.status===409){
      const concurrentRaw=await getFirestoreDocument(env,folderPath,mappingAccessToken);
      const concurrent=concurrentRaw?firestoreDocumentToPlain(concurrentRaw):null;
      if(String(concurrent?.driveFolderId||"")!==createdFolderId)throw Object.assign(new Error("A conflicting office profile folder mapping was created concurrently."),{status:409,code:"OFFICE_PROFILE_FOLDER_MAPPING_CONFLICT"});
      ownerProfileFolderId=String(concurrent.driveFolderId);
    }else if(!folderResponse.ok){
      throw Object.assign(new Error("The office Drive folder was created but its Firestore archive mapping could not be saved."),{status:503,code:"OFFICE_PROFILE_FOLDER_MAPPING_WRITE_FAILED"});
    }else{
      ownerProfileFolderId=createdFolderId;
    }
  }
  return {
    session,verification,officeProfileId,ownerProfileFolderId,active:true,
    readableConfidentialityLevels:Array.isArray(verification.readableConfidentialityLevels)?verification.readableConfidentialityLevels:["L1"],
    designatedL3:verification.designatedL3===true
  };
}

function signatureDraftFirestoreValue(value, key = "") {
  if (value === null || value === undefined) return { nullValue: null };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(item => signatureDraftFirestoreValue(item)) } };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === "string") { if (/(?:At|Date)$/.test(key) && /^\d{4}-\d{2}-\d{2}T/.test(value)) return { timestampValue: value }; return { stringValue: value }; }
  if (typeof value === "object") { if (Number.isFinite(Number(value.seconds)) && value.seconds !== undefined) return { timestampValue: new Date(Number(value.seconds) * 1000 + Number(value.nanoseconds || 0) / 1e6).toISOString() }; return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([name, item]) => [name, signatureDraftFirestoreValue(item, name)])) } }; }
  return { nullValue: null };
}

async function firebaseServiceAccountDiagnostic(env) {
  const raw = String(env?.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
  if (!raw) return { status: "binding absent" };
  let account;
  try { account = JSON.parse(raw); }
  catch { return { status: "not valid JSON" }; }
  if (!account || typeof account !== "object" ||
      !String(account.client_email || "").trim() ||
      !String(account.private_key || "").trim() ||
      !String(account.project_id || "").trim()) {
    return { status: "JSON missing client_email, private_key or project_id" };
  }
  if (String(account.project_id).trim() !== String(env?.FIREBASE_PROJECT_ID || "").trim()) {
    return { status: "project_id differs from FIREBASE_PROJECT_ID" };
  }
  try {
    await crypto.subtle.importKey("pkcs8", pemPrivateKeyBytes(account.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  } catch {
    return { status: "private key import failed" };
  }
  return { status: "valid" };
}

async function systemDiagnosticsRoute(request, env) {
  const serviceAccountDiagnostic = await firebaseServiceAccountDiagnostic(env);
  const base = { ok:false, workerCommit:String(env.GIT_SHA || "unknown"), workerName:String(env.IRPA_WORKER_NAME || "unknown"), workerEnvironment:String(env.IRPA_WORKER_ENVIRONMENT || env.IRPA_ENVIRONMENT || "production"), bindingNames:Object.keys(env || {}).sort(), integrationSecrets:[{"integration":"WordPress","name":"WORDPRESS_BASE_URL",bound:Boolean(String(env.WORDPRESS_BASE_URL || "").trim())},{"integration":"WordPress","name":"WORDPRESS_USERNAME",bound:Boolean(String(env.WORDPRESS_USERNAME || "").trim())},{"integration":"WordPress","name":"WORDPRESS_APPLICATION_PASSWORD",bound:Boolean(String(env.WORDPRESS_APPLICATION_PASSWORD || "").trim())},{"integration":"cPanel","name":"CPANEL_BASE_URL",bound:Boolean(String(env.CPANEL_BASE_URL || "").trim())},{"integration":"cPanel","name":"CPANEL_USERNAME",bound:Boolean(String(env.CPANEL_USERNAME || "").trim())},{"integration":"cPanel","name":"CPANEL_API_TOKEN",bound:Boolean(String(env.CPANEL_API_TOKEN || "").trim())},{"integration":"cPanel","name":"CPANEL_DOCUMENT_ROOT",bound:Boolean(String(env.CPANEL_DOCUMENT_ROOT || "").trim())},{"integration":"Meta","name":"META_APP_ID",bound:Boolean(String(env.META_APP_ID || "").trim())},{"integration":"Meta","name":"META_APP_SECRET",bound:Boolean(String(env.META_APP_SECRET || "").trim())},{"integration":"Meta","name":"META_TOKEN_ENCRYPTION_KEY",bound:Boolean(String(env.META_TOKEN_ENCRYPTION_KEY || "").trim())},{"integration":"Meta","name":"META_REDIRECT_URI",bound:Boolean(String(env.META_REDIRECT_URI || "").trim())},{"integration":"Meta","name":"META_GRAPH_API_VERSION",bound:Boolean(String(env.META_GRAPH_API_VERSION || "").trim())},{"integration":"LinkedIn","name":"LINKEDIN_CLIENT_ID",bound:Boolean(String(env.LINKEDIN_CLIENT_ID || "").trim())},{"integration":"LinkedIn","name":"LINKEDIN_CLIENT_SECRET",bound:Boolean(String(env.LINKEDIN_CLIENT_SECRET || "").trim())},{"integration":"LinkedIn","name":"LINKEDIN_REDIRECT_URI",bound:Boolean(String(env.LINKEDIN_REDIRECT_URI || "").trim())},{"integration":"X","name":"X_CLIENT_ID",bound:Boolean(String(env.X_CLIENT_ID || "").trim())},{"integration":"X","name":"X_CLIENT_SECRET",bound:Boolean(String(env.X_CLIENT_SECRET || "").trim())},{"integration":"X","name":"X_REDIRECT_URI",bound:Boolean(String(env.X_REDIRECT_URI || "").trim())},{"integration":"YouTube","name":"YOUTUBE_CLIENT_ID",bound:Boolean(String(env.YOUTUBE_CLIENT_ID || "").trim())},{"integration":"YouTube","name":"YOUTUBE_CLIENT_SECRET",bound:Boolean(String(env.YOUTUBE_CLIENT_SECRET || "").trim())},{"integration":"YouTube","name":"YOUTUBE_REDIRECT_URI",bound:Boolean(String(env.YOUTUBE_REDIRECT_URI || "").trim())},{"integration":"WhatsApp","name":"WHATSAPP_ACCESS_TOKEN",bound:Boolean(String(env.WHATSAPP_ACCESS_TOKEN || "").trim())},{"integration":"WhatsApp","name":"WHATSAPP_PHONE_NUMBER_ID",bound:Boolean(String(env.WHATSAPP_PHONE_NUMBER_ID || "").trim())}], firebaseProjectId:String(env.FIREBASE_PROJECT_ID || "unconfigured"), serviceAccountDiagnostic, requiredConfiguration:{ FIREBASE_SERVICE_ACCOUNT_JSON:Boolean(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim()), FIREBASE_PROJECT_ID:Boolean(String(env.FIREBASE_PROJECT_ID || "").trim()), GIT_SHA:Boolean(String(env.GIT_SHA || "").trim()) }, adminToken:{created:false}, firestoreRead:{attempted:false,ok:false} };
  try {
    const claims = await authenticateFirebaseRequest(request, env);
    const uid = String(claims.user_id || "");
    const email = String(claims.email || "").trim().toLowerCase();
    const profile = await getFirestoreDocument(env, "adminProfiles/" + uid, claims.token);
    const isAdmin = email === "irpa2412@gmail.com" || Boolean(profile?.fields?.active?.booleanValue === true && profile?.fields?.role?.stringValue === "Administrator");
    if (!isAdmin) return json({...base,error:"Administrator authorization is required."},403,corsHeaders(request));
    let token;
    try { token = await getFirestoreAdminAccessToken(env); base.adminToken = {created:true}; }
    catch (error) { base.adminToken = {created:false,error:String(error?.message || error).slice(0,220)}; return json({...base,error:"Admin token creation/exchange failed."},200,corsHeaders(request)); }
    base.firestoreRead = {attempted:true,ok:false,target:"adminProfiles/" + uid};
    try { const doc = await getFirestoreDocument(env,"adminProfiles/" + uid,token); base.firestoreRead = {attempted:true,ok:true,documentFound:Boolean(doc?.fields),target:"adminProfiles/" + uid}; }
    catch(error) { base.firestoreRead.error = String(error?.message || error).slice(0,220); }
    base.ok = base.adminToken.created && base.firestoreRead.ok;
    return json(base,200,corsHeaders(request));
  } catch(error) { return json({...base,error:String(error?.message || error).slice(0,220)},Number(error?.status)||401,corsHeaders(request)); }
}

async function listFirestoreDocumentsByFieldPaged(env,collectionId,fieldName,value,token){
  const rows=[];
  let cursor=null,pages=0;
  while(true){
    const structuredQuery={from:[{collectionId}],where:{fieldFilter:{field:{fieldPath:fieldName},op:"EQUAL",value:{stringValue:String(value)}}},orderBy:[{field:{fieldPath:"__name__"},direction:"ASCENDING"}],limit:100};
    if(cursor)structuredQuery.startAt={values:[{referenceValue:cursor}],before:false};
    const response=await fetch("https://firestore.googleapis.com/v1/projects/"+getFirebaseProjectId(env)+"/databases/(default)/documents:runQuery",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({structuredQuery})});
    if(!response.ok)throw Object.assign(new Error("Unable to retrieve the office-profile document register."),{status:503,code:"PROFILE_DOCUMENT_REGISTER_UNAVAILABLE"});
    const payload=await response.json();
    const page=(payload||[]).filter(row=>row.document).map(row=>row.document);
    rows.push(...page);pages+=1;
    if(page.length<100)break;
    cursor=page[page.length-1].name;
    if(pages>=500)throw Object.assign(new Error("The office-profile document register exceeded its pagination safety limit."),{status:503,code:"PROFILE_DOCUMENT_REGISTER_LIMIT"});
  }
  return rows;
}

async function getSignatureOfficeDocumentsRoute(request,env){
  const requestId=crypto.randomUUID();
  try{
    const claims=await authenticateFirebaseRequest(request,env);
    const actorUid=String(claims.user_id||"").trim();
    if(!actorUid)return json({ok:false,code:"TOKEN_INVALID",requestId},401,corsHeaders(request));
    if(!officeDocumentAttributionEnabled(env))return json({ok:false,code:"OFFICE_OWNERSHIP_DISABLED",requestId},409,{...corsHeaders(request),"Cache-Control":"no-store"});
    const token=await getFirestoreAdminAccessToken(env);
    const officeContext=await resolveSignatureOfficeContext(request,env,claims,token);
    const [officeRows,personalRows]=await Promise.all([
      listFirestoreDocumentsByFieldPaged(env,"signatures","profileId",officeContext.officeProfileId,token),
      listFirestoreDocumentsByFieldPaged(env,"signatures","signerUid",actorUid,token)
    ]);
    const rows=[...new Map([...officeRows,...personalRows].map(row=>[String(row.name||""),row])).values()];
    const documents=[];
    for(const row of rows){
      const id=String(row.name||"").split("/").pop();
      if(!id)continue;
      const data={id,...(firestoreDocumentToPlain(row)||{})};
      if(data.personalCopyDeleted===true||!data.signerArchiveUrl)continue;
      if(!officeDelegationScopeAllowsDocument(officeContext.verification,data))continue;
      const officeOwned=String(data.ownerProfileId||data.profileId||"")===officeContext.officeProfileId;
      const personalSigner=String(data.signerUid||"")===actorUid&&data.copyRole!=="OfficeOwner";
      if(!officeOwned&&!personalSigner)continue;
      if(officeOwned&&!officeDocumentReadAllowed(data,{profileId:officeContext.officeProfileId,active:true,readableConfidentialityLevels:officeContext.readableConfidentialityLevels,designatedL3:officeContext.designatedL3}))continue;
      if(personalSigner){
        const level=resolveOfficeConfidentialityLevel(data);
        const levels=Array.isArray(officeContext.readableConfidentialityLevels)?officeContext.readableConfidentialityLevels.map(value=>String(value||"").toUpperCase()):["L1"];
        if(!level||(level!=="L1"&&!levels.includes(level))||(level==="L3"&&officeContext.designatedL3!==true))continue;
      }
      const {
        ownerUid,senderUid,signerUid,signerEmail,signerId,actorUid:recordActorUid,
        ...safe
      }=data;
      documents.push(safe);
    }
    documents.sort((a,b)=>{
      const at=a.signedAt?.seconds?Number(a.signedAt.seconds)*1000:Date.parse(a.signedAt||0);
      const bt=b.signedAt?.seconds?Number(b.signedAt.seconds)*1000:Date.parse(b.signedAt||0);
      return bt-at;
    });
    return json({ok:true,requestId,profileId:officeContext.officeProfileId,documents},200,{...corsHeaders(request),"Cache-Control":"no-store"});
  }catch(error){
    const status=Number(error?.status)||503;
    const code=String(error?.code||"PROFILE_LOOKUP_FAILED");
    return json({ok:false,code,requestId},status,corsHeaders(request));
  }
}

async function getSignatureWorkflowListRoute(request, env) {
  const requestId = crypto.randomUUID();
  let claims;
  try { claims = await authenticateFirebaseRequest(request, env); }
  catch (error) {
    const code = ["TOKEN_INVALID","PROFILE_LOOKUP_FAILED","NOT_ACTIVATED"].includes(error?.code) ? error.code : "TOKEN_INVALID";
    const status = code === "PROFILE_LOOKUP_FAILED" ? 503 : code === "NOT_ACTIVATED" ? 403 : 401;
    return json({ok:false,code,requestId},status,corsHeaders(request));
  }
  const actorUid = String(claims.user_id || "").trim();
  if (!actorUid) return json({ok:false,code:"TOKEN_INVALID",requestId},401,corsHeaders(request));
  try {
    const token = await getFirestoreAdminAccessToken(env);
    const officeContext = officeDocumentAttributionEnabled(env) ? await resolveSignatureOfficeContext(request,env,claims,token) : null;
    const adminProfile = await getFirestoreDocument(env, "adminProfiles/" + actorUid, token);
    const isAdmin = Boolean(adminProfile?.fields?.active?.booleanValue === true && adminProfile?.fields?.role?.stringValue === "Administrator");
    let personalProfile = await getFirestoreDocument(env, "signatureProfiles/" + actorUid, token);
    if (!personalProfile && claims.email) {
      const matches = await getFirestoreDocumentsByEmail(env, "signatureProfiles", claims.email, token);
      personalProfile = matches[0] || null;
    }
    const profileFields = personalProfile?.fields || {};
    const profileEmails = ["email","primaryEmail","secondaryEmail","alternateEmail","personalEmail","workEmail","contactEmail"]
      .map(key => String(profileFields[key]?.stringValue || "").trim().toLowerCase()).filter(Boolean);
    if (claims.firebaseClaims?.emailVerified && claims.email) profileEmails.push(String(claims.email).trim().toLowerCase());
    const authenticatedEmails = [...new Set(profileEmails)];
    const listCollection = async collectionId => {
      const rows = [];
      let pageToken = "";
      let pages = 0;
      do {
        const url = new URL("https://firestore.googleapis.com/v1/projects/" + getFirebaseProjectId(env) + "/databases/(default)/documents/" + collectionId);
        url.searchParams.set("pageSize","1000");
        if (pageToken) url.searchParams.set("pageToken",pageToken);
        const response = await fetch(url.toString(),{headers:{Authorization:"Bearer " + token}});
        if (!response.ok) throw new Error("Unable to retrieve " + collectionId + " records.");
        const payload = await response.json();
        rows.push(...(payload.documents || []));
        pageToken = payload.nextPageToken || "";
        pages += 1;
        if (pages > 500) throw new Error("Collection pagination safety limit exceeded.");
      } while (pageToken);
      return rows;
    };
    const [signatureRows, legacyRows] = await Promise.all([
      listCollection("signatureEnvelopes"),
      listCollection("envelopes")
    ]);
    const unique = new Map();
    for (const row of [...signatureRows,...legacyRows]) {
      const id = String(row.name || "").split("/").pop();
      if (id) unique.set(id,row);
    }
    const envelopes = [];
    for (const [id,row] of unique) {
      const envelope = {id,...(firestoreDocumentToPlain(row)||{})};
      if(officeContext&&!officeDelegationScopeAllowsDocument(officeContext.verification,envelope))continue;
      const filtered = filterSignatureEnvelopeForCaller(envelope,{authenticatedUid:actorUid,authenticatedEmails,isAdmin,activeProfileId:officeContext?.officeProfileId||"",activeProfileActive:officeContext?.active===true,readableConfidentialityLevels:officeContext?.readableConfidentialityLevels||["L1"],designatedL3:officeContext?.designatedL3===true});
      if (filtered.allowed) envelopes.push(filtered.view);
    }
    envelopes.sort((a,b)=>String(b.updatedAt||b.createdAt||"").localeCompare(String(a.updatedAt||a.createdAt||"")));
    return json({ok:true,requestId,totalScanned:signatureRows.length+legacyRows.length,envelopes},200,{...corsHeaders(request),"Cache-Control":"no-store"});
  } catch (error) {
    return json({ok:false,code:"PROFILE_LOOKUP_FAILED",requestId},503,corsHeaders(request));
  }
}

async function getSignatureWorkflowViewRoute(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const actorUid = String(claims.user_id || "").trim();
  if (!actorUid) return json({ok:false,error:"Authenticated identity is required."},401,corsHeaders(request));
  const url = new URL(request.url);
  const envelopeId = String(url.searchParams.get("envelopeId") || "").trim();
  if (!/^[A-Za-z0-9_-]{6,150}$/.test(envelopeId)) return json({ok:false,error:"A valid envelopeId is required."},400,corsHeaders(request));
  const token = await getFirestoreAdminAccessToken(env);
  const record = await getFirestoreDocument(env, "signatureEnvelopes/" + envelopeId, token);
  if (!record?.fields) return json({ok:false,error:"Signing envelope not found."},404,corsHeaders(request));
  const envelope = {id:envelopeId,...(firestoreDocumentToPlain(record)||{})};
  const officeContext = officeDocumentAttributionEnabled(env) ? await resolveSignatureOfficeContext(request,env,claims,token) : null;
  const adminProfile = await getFirestoreDocument(env, "adminProfiles/" + actorUid, token);
  const isAdmin = Boolean(adminProfile?.fields?.active?.booleanValue === true && adminProfile?.fields?.role?.stringValue === "Administrator");
  if(officeContext&&!officeDelegationScopeAllowsDocument(officeContext.verification,envelope))return json({ok:false,error:"The active office delegation does not cover this document type."},404,corsHeaders(request));
  const filtered = filterSignatureEnvelopeForCaller(envelope,{authenticatedUid:actorUid,isAdmin,activeProfileId:officeContext?.officeProfileId||"",activeProfileActive:officeContext?.active===true,readableConfidentialityLevels:officeContext?.readableConfidentialityLevels||["L1"],designatedL3:officeContext?.designatedL3===true});
  if (!filtered.allowed) return json({ok:false,error:"This signing envelope is not available to this account."},404,corsHeaders(request));
  return json({ok:true,envelope:filtered.view,visibilityScope:filtered.scope},200,{...corsHeaders(request),"Cache-Control":"no-store"});
}

async function addSignerDryRunRoute(request, env) {
  const cors = corsHeaders(request);
  let claims;
  try { claims = await authenticateFirebaseRequest(request, env); }
  catch (error) { return json({ok:false,error:"Authentication required.",detail:String(error?.message||"").slice(0,120),writesPerformed:false},401,cors); }
  const body = await request.json().catch(() => ({}));
  const envelopeId = String(body.envelopeId || body.draft?.envelopeReference || "").trim();
  const signer = body.signer || body.recipient || null;
  const fields = Array.isArray(body.fields) ? body.fields : Array.isArray(body.draft?.fields) ? body.draft.fields : [];
  if (!envelopeId || !signer || typeof signer !== "object") return json({ok:false,error:"Dry-run requires envelopeId and a signer object; no changes were made.",writesPerformed:false},400,cors);
  if (!/^[A-Za-z0-9_-]{6,150}$/.test(envelopeId)) return json({ok:false,error:"Invalid envelopeId.",writesPerformed:false},400,cors);
  const token = await getFirestoreAdminAccessToken(env);
  const uid = String(claims.user_id || "");
  const adminProfile = await getFirestoreDocument(env,"adminProfiles/"+uid,token);
  const admin = Boolean(adminProfile?.fields?.active?.booleanValue === true && adminProfile?.fields?.role?.stringValue === "Administrator");
  const record = await getFirestoreDocument(env,"signatureEnvelopes/"+envelopeId,token);
  if (!record?.fields) return json({ok:false,error:"Envelope not found or not accessible.",writesPerformed:false},404,cors);
  const envelope = firestoreDocumentToPlain(record) || {};
  if (!admin && String(envelope.ownerUid || envelope.senderUid || "") !== uid) return json({ok:false,error:"Only the envelope owner, sender, or administrator may dry-run signer assignments.",writesPerformed:false},403,cors);
  const signerUid = String(signer.uid || signer.userId || "").trim();
  const signerEmail = String(signer.email || "").trim().toLowerCase();
  const signerName = String(signer.name || signer.displayName || "").trim();
  const level = Number(signer.level || signer.signingLevel || 0);
  const issues = [];
  if (!signerUid && !signerEmail) issues.push("Signer requires a verified UID or email.");
  if (!signerName) issues.push("Signer display name is required.");
  if (!Number.isInteger(level) || level < 1 || level > 50) issues.push("Signer level must be an integer from 1 to 50.");
  const recipients = Array.isArray(envelope.recipients) ? envelope.recipients : [];
  if ((signerUid && recipients.some(r => String(r.uid || "") === signerUid)) || (signerEmail && recipients.some(r => String(r.email || "").trim().toLowerCase() === signerEmail))) issues.push("Signer is already assigned to this envelope.");
  if (fields.some(field => !field || (!String(field.fieldId || "").trim()) || (field.signerUid && signerUid && String(field.signerUid) !== signerUid))) issues.push("Each proposed field must have a fieldId and must be assigned to this signer.");
  return json({ok:issues.length===0,envelopeId,mode:"dry-run",wouldAddSigner:issues.length===0,signerPreview:{uid:signerUid||"(resolved by email)",email:signerEmail||"(not supplied)",name:signerName,level},fieldCount:fields.length,issues,writesPerformed:false,driveMutationsPerformed:false,message:issues.length?"Dry-run found validation issues; no changes were made.":"Signer assignment passed validation; no changes were made."},200,cors);
}

async function saveSignatureWorkflowDraftRoute(request, env) {
  let step = "Firebase authentication";
  try {
    const claims = await authenticateFirebaseRequest(request, env);
    const uid = String(claims.user_id || "");
    const email = String(claims.email || "").trim().toLowerCase();
    const adminToken = await getFirestoreAdminAccessToken(env);
    step = "Resolve active administrator/member/employee authority";
    const adminProfile = await getFirestoreDocument(env, "adminProfiles/" + uid, adminToken);
    const activeAdmin = Boolean(adminProfile && adminProfile.fields && adminProfile.fields.active && adminProfile.fields.active.booleanValue === true && adminProfile.fields.role && adminProfile.fields.role.stringValue === "Administrator");
    const officeContext = officeDocumentAttributionEnabled(env) ? await resolveSignatureOfficeContext(request,env,claims,adminToken) : null;
    const officeAttribution = officeContext ? resolveDocumentOfficeAttribution({enabled:true,authenticatedUid:uid,selectedAuthority:officeContext.session.authorityRole,authorityVerification:officeContext.verification,officeProfileId:officeContext.officeProfileId}) : null;
    let member = await getFirestoreDocument(env, "members/" + uid, adminToken);
    if (!member && email) member = (await getFirestoreDocumentsByEmail(env, "members", email, adminToken))[0] || null;
    let employee = await getFirestoreDocument(env, "employees/" + uid, adminToken);
    if (!employee && email) employee = (await getFirestoreDocumentsByEmail(env, "employees", email, adminToken))[0] || null;
    const memberStatus = member && member.fields && ((member.fields.status && member.fields.status.stringValue) || (member.fields.registrationStatus && member.fields.registrationStatus.stringValue) || "");
    const employeeStatus = employee && employee.fields && ((employee.fields.status && employee.fields.status.stringValue) || (employee.fields.employmentStatus && employee.fields.employmentStatus.stringValue) || (employee.fields.registrationStatus && employee.fields.registrationStatus.stringValue) || "");
    const activeMember = Boolean(member && member.fields) && ["Active", "Activated"].includes(memberStatus) && !(member.fields.accountActivated && member.fields.accountActivated.booleanValue === false);
    const activeEmployee = Boolean(employee && employee.fields) && ["Active", "Activated"].includes(employeeStatus) && !(employee.fields.accountActivated && employee.fields.accountActivated.booleanValue === false);
    if (!activeAdmin && !activeMember && !activeEmployee) return json({ok:false,step,error:"An active IRPA administrator, member or employee profile is required to save a signing draft."},403,corsHeaders(request));
    step = "Validate draft and source controlled document";
    const body = await request.json();
    const draft = body && body.draft || {};
    const envelopeId = String(draft.envelopeReference || body.envelopeId || "").trim();
    const documentId = String(draft.documentId || "").trim();
    if (!/^[A-Za-z0-9_-]{6,150}$/.test(envelopeId) || !/^[A-Za-z0-9_-]{1,150}$/.test(documentId) || !String(draft.title || "").trim() || !String(draft.documentUrl || "").trim()) return json({ok:false,step,error:"A valid envelope ID, title, canonical document ID and controlled document URL are required."},400,corsHeaders(request));
    const source = await getFirestoreDocument(env, "documents/" + documentId, adminToken);
    if (!source || !source.fields) return json({ok:false,step,error:"The selected controlled document was not found."},404,corsHeaders(request));
    const sourceData = firestoreDocumentToPlain(source) || {};
    const confidentialityLevel=officeAttribution?resolveOfficeConfidentialityLevel(sourceData):null;
    const sourceClassification=String(sourceData.classification||sourceData.documentClassification||draft.documentClassification||"").trim().toLowerCase();
    const confidentialRequired=draft.confidentialDocument===true||sourceClassification==="confidential";
    const declaration=draft.confidentialityDeclaration&&typeof draft.confidentialityDeclaration==="object"?draft.confidentialityDeclaration:null;
    if(confidentialRequired&&(!declaration||declaration.accepted!==true||declaration.version!=="IRPA-CONFIDENTIAL-SIGNING-1.0"||declaration.text!=="I confirm that this document is confidential and should be handled only by people authorised to access it under IRPA's applicable confidentiality and access controls. I understand that this declaration does not grant access or change existing signing or approval authorities."||declaration.actorUid!==uid))return json({ok:false,step,error:"A valid owner acknowledgement of the IRPA confidential-signing declaration is required before this envelope can be saved."},400,corsHeaders(request));
    if(officeAttribution&&!confidentialityLevel)return json({ok:false,step,error:"The source document has no supported confidentiality level; office-owned signing is blocked."},409,corsHeaders(request));
    if(officeContext&&!officeDelegationScopeAllowsDocument(officeContext.verification,sourceData))return json({ok:false,step,error:"The active office delegation does not cover this document type."},403,corsHeaders(request));
    const sourceOwnershipAllowed=officeAttribution?signatureDraftOwnershipAllowed(sourceData,uid,false,officeAttribution.ownerProfileId):signatureDraftOwnershipAllowed(sourceData,uid,activeAdmin);
    if (!sourceOwnershipAllowed) return json({ok:false,step,error:"The selected office profile does not own or have access to this source document."},403,corsHeaders(request));
    const existing = await getFirestoreDocument(env, "signatureEnvelopes/" + envelopeId, adminToken);
    const existingData = firestoreDocumentToPlain(existing) || {};
    if (existing && officeAttribution && String(existingData.ownerProfileId||"")!==officeAttribution.ownerProfileId) return json({ok:false,step,error:"An existing draft cannot be re-attributed to a different office profile. Preserve it and create a new office-owned draft."},409,corsHeaders(request));
    if (existing && !officeAttribution && String(existingData.ownerUid || existingData.senderUid || "") !== uid) return json({ok:false,step,error:"Only the original signing-draft owner may update this envelope."},403,corsHeaders(request));
    let recipients = Array.isArray(draft.recipients) ? draft.recipients : [];
    if(officeAttribution)recipients=recipients.map(recipient=>String(recipient?.uid||"")===uid?{...recipient,name:officeAttribution.ownerName,title:officeAttribution.ownerTitle,role:officeAttribution.ownerAuthorityRole}:recipient);
    const signingMode = String(draft.signingMode || "Sequential");
    const validationError = validateSignatureDraftRecipients(recipients,signingMode);
    if (validationError) return json({ok:false,step,error:validationError},400,corsHeaders(request));
    const fields = (Array.isArray(draft.fields) ? draft.fields : []).map(field => {
      const page=Number(field?.page||1),x=Number(field?.x??10),y=Number(field?.y??12),width=Number(field?.width??24),height=Number(field?.height??9);
      if(!Number.isInteger(page)||page<1||page>500||![x,y,width,height].every(Number.isFinite)||x<0||y<0||width<=0||height<=0||x+width>100||y+height>100) throw Object.assign(new Error("Every signing field must have a valid page number and position."),{status:400});
      const prepared={...field,page,x,y,width,height};
      if(["Signature","Initials"].includes(prepared.type)){delete prepared.value;delete prepared.signatureData;delete prepared.signatureUrl;delete prepared.signatureValue;}
      return prepared;
    });
    const ownerSigningEnabled = body.ownerSigningEnabled === true;
    const ownerSignatureFields = fields.filter(field => field && field.signerUid === uid && field.type === "Signature" && field.required !== false);
    if (ownerSigningEnabled && ownerSignatureFields.length === 0) return json({ok:false,step,error:"Owner signature is required, but no required Signature field is explicitly assigned to the authenticated owner."},400,corsHeaders(request));
    if (!ownerSigningEnabled && fields.some(field => field && field.signerUid === uid && field.type === "Signature")) return json({ok:false,step,error:"An owner Signature field is assigned while the owner signature requirement is disabled."},400,corsHeaders(request));
    const participantUids = Array.from(new Set(recipients.map(item => String(item && item.uid || "")).filter(Boolean)));
    if (!participantUids.includes(uid)) return json({ok:false,step,error:"The authenticated owner must be a participant in the signing envelope."},400,corsHeaders(request));
    if (fields.some(field => field && field.signerUid && !participantUids.includes(String(field.signerUid)))) return json({ok:false,step,error:"Every assigned field must belong to a participant in this envelope."},400,corsHeaders(request));
    const now = new Date().toISOString();
    const envelope = {...draft,envelopeReference:envelopeId,title:String(draft.title).trim(),documentId,senderUid:uid,senderEmail:email,ownerUid:uid,ownerEmail:email,documentClassification:confidentialRequired?"Confidential":draft.documentClassification||sourceData.classification||"Public",confidentialDocument:confidentialRequired,confidentialityDeclaration:confidentialRequired?{accepted:true,version:declaration.version,text:declaration.text,acceptedAt:now,actorUid:uid}:null,...(officeAttribution?{ownerProfileId:officeAttribution.ownerProfileId,ownerProfileFolderId:officeContext.ownerProfileFolderId,confidentialityLevel,ownerAuthorityRole:officeAttribution.ownerAuthorityRole,ownerAuthorityCapacity:officeAttribution.ownerAuthorityCapacity,ownerAuthorityDelegationId:officeAttribution.ownerAuthorityDelegationId,ownerAuthorityActorSourceRecordId:officeAttribution.ownerAuthorityActorSourceRecordId,ownerAuthorityVerificationMethod:officeAttribution.ownerAuthorityVerificationMethod,ownerAuthorityDelegationScope:officeAttribution.ownerAuthorityDelegationScope,ownerAttributionRuleVersion:officeAttribution.ownerAttributionRuleVersion,ownerAuthoritySourceCollection:officeAttribution.ownerAuthoritySourceCollection,ownerAuthoritySourceRecordId:officeAttribution.ownerAuthoritySourceRecordId,ownerName:officeAttribution.ownerName,ownerTitle:officeAttribution.ownerTitle}:{}),recordOrigin:String(sourceData.recordOrigin || "PRODUCTION").toUpperCase()==="TRIAL"?"TRIAL":"PRODUCTION",trialData:String(sourceData.recordOrigin || "PRODUCTION").toUpperCase()==="TRIAL",status:"Draft",signingMode,recipients,fields,participantUids,actionUids:Array.from(new Set(fields.map(field=>String(field && field.signerUid || "")).filter(Boolean))),updatedAt:now,...(existing?{}:{createdAt:now})};
    delete envelope.id;
    step = "Commit envelope, source-document link and audit event atomically";
    const base = "projects/" + getFirebaseProjectId(env) + "/databases/(default)/documents";
    const eventId = "signature-draft-" + Date.now() + "-" + crypto.randomUUID().slice(0,10);
    const event = {envelopeId,event:"Owner Section Saved",details:{ownerUid:uid,confidentialDocument:confidentialRequired,confidentialityDeclarationAccepted:confidentialRequired,confidentialityDeclarationVersion:confidentialRequired?declaration.version:null,ownerProfileId:officeAttribution?.ownerProfileId||null,ownerAuthorityRole:officeAttribution?.ownerAuthorityRole||null,ownerAuthorityCapacity:officeAttribution?.ownerAuthorityCapacity||null,ownerSignatureRequired:ownerSigningEnabled,assignedOwnerSignatureFieldIds:ownerSignatureFields.map(field=>String(field.fieldId||"")),fieldCount:fields.filter(field=>field && field.signerUid===uid).length,recipientCount:recipients.length,writePath:"authenticated-worker"},actorUid:uid,actorEmail:email,createdAt:now};
    const docFields = {signatureEnvelopeId:signatureDraftFirestoreValue(envelopeId),signatureReference:signatureDraftFirestoreValue(envelopeId),signatureStatus:signatureDraftFirestoreValue("Draft"),signatureOwnerUid:signatureDraftFirestoreValue(uid),workflowOwnerSectionSaved:signatureDraftFirestoreValue(true),authorizationRequestId:signatureDraftFirestoreValue(draft.authorizationRequestId || null),authorizationReference:signatureDraftFirestoreValue(draft.authorizationReference || null),updatedAt:signatureDraftFirestoreValue(now)};
    const writes = [
      {update:{name:base+"/signatureEnvelopes/"+envelopeId,fields:signatureDraftFirestoreValue(envelope).mapValue.fields},updateMask:{fieldPaths:Object.keys(envelope)},currentDocument:{exists:Boolean(existing)}},
      {update:{name:base+"/documents/"+documentId,fields:docFields},updateMask:{fieldPaths:Object.keys(docFields)},currentDocument:{exists:true}},
      {update:{name:base+"/signatureEvents/"+eventId,fields:signatureDraftFirestoreValue(event).mapValue.fields},currentDocument:{exists:false}}
    ];
    step = "Firestore commit";
    const response = await fetch("https://firestore.googleapis.com/v1/projects/"+getFirebaseProjectId(env)+"/databases/(default)/documents:commit",{method:"POST",headers:{Authorization:"Bearer "+adminToken,"Content-Type":"application/json"},body:JSON.stringify({writes})});
    if (!response.ok) { const detail=await response.json().catch(()=>({})); const ge=detail && detail.error || {}; const err=new Error(String(ge.message || "Google returned no error message").replace(/[\r\n]/g," ").slice(0,240)); err.firestoreHttpStatus=response.status; err.googleStatus=String(ge.status || "UNKNOWN").slice(0,100); err.googleMessage=String(ge.message || "No Google error message").replace(/[\r\n]/g," ").slice(0,240); throw err; }
    return json({ok:true,envelopeId,draft:envelope,writePath:"authenticated-worker",atomic:true},200,corsHeaders(request));
  } catch (error) { const failedStep=String(error?.diagnosticStep||step); const diagnostics={step:failedStep,firestoreHttpStatus:Number(error?.firestoreHttpStatus)||null,googleStatus:String(error?.googleStatus||"UNKNOWN"),googleMessage:String(error?.googleMessage||error?.message||"No detail").replace(/[\r\n]/g," ").slice(0,240)}; console.error("Signature workflow draft save failed",diagnostics); return json({ok:false,step:failedStep,error:failedStep+" failed: "+String(error?.message||error).replace(/[\r\n]/g," ").slice(0,240),diagnostics},Number(error?.status)||500,corsHeaders(request)); }
}
async function mutateSignatureWorkflowEnvelopeRoute(request,env) {
  let step="Firebase authentication";
  try {
    const claims=await authenticateFirebaseRequest(request,env);
    const uid=String(claims.user_id||"");
    const body=await request.json().catch(()=>({}));
    const envelopeId=String(body.envelopeId||"").trim();
    const action=String(body.action||"");
    const details=body.details&&typeof body.details==="object"?body.details:{};
    if(!/^[A-Za-z0-9_-]{6,150}$/.test(envelopeId))return json({ok:false,error:"A valid envelope ID is required."},400,corsHeaders(request));
    if(!["start","attach-gateway","invitation-sent","initial-invitation-sent"].includes(action))return json({ok:false,error:"Unsupported signing-envelope mutation."},400,corsHeaders(request));
    step="Load envelope and verify owner/participant authority";
    const token=await getFirestoreAdminAccessToken(env);
    const record=await getFirestoreDocument(env,"signatureEnvelopes/"+envelopeId,token);
    if(!record?.fields)return json({ok:false,error:"Signing envelope not found."},404,corsHeaders(request));
    const envelope=firestoreDocumentToPlain(record)||{};
    const ownerUid=String(envelope.ownerUid||envelope.senderUid||"");
    if(ownerUid!==uid)return json({ok:false,error:"Only the original envelope owner may perform this operation."},403,corsHeaders(request));
    const now=new Date().toISOString();
    const patch={updatedAt:now};
    let eventName="";
    let eventDetails={actorUid:uid};
    if(action==="start"){
      if(String(envelope.status||"")!=="Draft")return json({ok:false,error:"Only a draft envelope can be started."},409,corsHeaders(request));
      if(String(details.workflowStartedByUid||"")!==uid)return json({ok:false,error:"Workflow starter does not match the authenticated owner."},403,corsHeaders(request));
      patch.status=String(details.status||"Shared")==="In Progress"?"In Progress":"Shared";
      patch.workflowStartedAt=now;patch.workflowStartedByUid=uid;
      if(details.gateway&&typeof details.gateway==="object"){
        const g=details.gateway;
        if(!/^[A-Za-z0-9_-]{6,150}$/.test(String(g.gatewayEnvelopeId||"")))return json({ok:false,error:"A valid Gateway envelope reference is required."},400,corsHeaders(request));
        Object.assign(patch,{gatewayEnvelopeId:String(g.gatewayEnvelopeId),gatewayDocumentId:g.gatewayDocumentId||null,gatewayOriginalHash:g.gatewayOriginalHash||null,gatewaySigningStatus:String(g.gatewaySigningStatus||"Sent"),gatewayBridgeStatus:"Connected",gatewayEvidenceSchema:"IRPA-CRYPTOGRAPHIC-EVIDENCE-1",gatewayInvitationStatus:String(g.gatewayInvitationStatus||"Sent"),gatewayInvitationFailures:Math.max(0,Number(g.gatewayInvitationFailures)||0)});
      }
      eventName="Workflow Started";eventDetails={...eventDetails,currentSignerUid:envelope.currentSignerUid||null,gatewayEnvelopeId:patch.gatewayEnvelopeId||null};
    } else if(action==="attach-gateway"){
      if(!/^[A-Za-z0-9_-]{6,150}$/.test(String(details.gatewayEnvelopeId||"")))return json({ok:false,error:"A valid Gateway envelope reference is required."},400,corsHeaders(request));
      patch.gatewayEnvelopeId=String(details.gatewayEnvelopeId);
      patch.gatewayEmailLinkStatus=String(details.gatewayEmailLinkStatus||"Sent");
      patch.gatewayEmailLinkSignerCount=Math.max(0,Number(details.gatewayEmailLinkSignerCount)||0);
      patch.gatewayEmailLinkInvitations=Array.isArray(details.gatewayEmailLinkInvitations)?details.gatewayEmailLinkInvitations.map(item=>({signerUid:String(item?.signerUid||item?.uid||""),status:String(item?.status||"Sent")})):[];
      patch.gatewayEmailLinkUpdatedAt=now;
      eventName="Gateway Email-link Envelope Attached";
      eventDetails={...eventDetails,gatewayEnvelopeId:patch.gatewayEnvelopeId,invitationCount:patch.gatewayEmailLinkSignerCount};
    } else {
      const signerUid=String(details.signerUid||"");
      const participants=Array.isArray(envelope.participantUids)?envelope.participantUids.map(String):[];
      if(!signerUid||!participants.includes(signerUid))return json({ok:false,error:"Invitation recipient is not an assigned envelope participant."},403,corsHeaders(request));
      const deliveryStatus=String(details.deliveryStatus||"Sent").slice(0,40);
      if(action==="invitation-sent"){if(String(envelope.status||"")==="Draft")patch.status="Sent";patch.invitationStatus=deliveryStatus;patch.invitationSentAt=now;patch.invitationSentByUid=uid;patch.invitationSentByEmail=String(claims.email||"").trim().toLowerCase();}
      else {patch.currentSignerEmail=String((envelope.recipients||[]).find(r=>String(r.uid||"")===signerUid)?.email||"").trim().toLowerCase();patch.currentSignerName=String((envelope.recipients||[]).find(r=>String(r.uid||"")===signerUid)?.name||"");patch.currentSignerInvitationStatus=deliveryStatus;patch.currentSignerInvitationSentAt=now;}
      eventName=action==="invitation-sent"?"Signing Invitation Sent":"Initial Signer Invitation Sent";
      eventDetails={...eventDetails,signerUid,deliveryStatus};
    }
    step="Commit authorized envelope mutation and audit event atomically";
    const base="projects/"+getFirebaseProjectId(env)+"/databases/(default)/documents";
    const eventId="signature-mutation-"+Date.now()+"-"+crypto.randomUUID().slice(0,10);
    const event={envelopeId,event:eventName,actorUid:uid,details:eventDetails,createdAt:now};
    const fields=Object.fromEntries(Object.entries(patch).map(([key,value])=>[key,signatureDraftFirestoreValue(value,key)]));
    const writes=[
      {update:{name:base+"/signatureEnvelopes/"+envelopeId,fields},updateMask:{fieldPaths:Object.keys(fields)},currentDocument:{exists:true}},
      {update:{name:base+"/signatureEvents/"+eventId,fields:signatureDraftFirestoreValue(event).mapValue.fields},currentDocument:{exists:false}}
    ];
    const response=await fetch("https://firestore.googleapis.com/v1/projects/"+getFirebaseProjectId(env)+"/databases/(default)/documents:commit",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({writes})});
    if(!response.ok){const detail=await response.json().catch(()=>({}));const ge=detail?.error||{};const error=new Error(String(ge.message||"Firestore rejected the authorized envelope update.").replace(/[\\r\\n]/g," ").slice(0,240));error.firestoreHttpStatus=response.status;throw error;}
    return json({ok:true,envelopeId,action,writePath:"authenticated-gateway",auditRecorded:true,atomic:true},200,corsHeaders(request));
  }catch(error){console.error("Signature envelope mutation failed",{step,message:String(error?.message||error).slice(0,240),firestoreHttpStatus:error?.firestoreHttpStatus||null});return json({ok:false,error:String(error?.message||"The signing-envelope mutation failed.").slice(0,240),step},Number(error?.status)||500,corsHeaders(request));}
}

async function reconcileSignatureDocumentIds(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const adminRecord = await getFirestoreDocument(env, `adminProfiles/${claims.user_id}`, await getFirestoreAdminAccessToken(env));
  if (!(adminRecord?.fields?.active?.booleanValue===true && adminRecord?.fields?.role?.stringValue==="Administrator")) return json({ok:false,error:"Administrator authorization is required for signature-pathway diagnostics."},403,corsHeaders(request));
  const body = await request.json().catch(() => ({}));
  if (body?.repairMismatches === true) return json({ok:false,error:"This diagnostic endpoint is read-only. Document and Drive metadata repair is not permitted."},400,corsHeaders(request));
  const dryRun = true;
  const autoDiscover = body?.autoDiscover === true || !Array.isArray(body.documents) || body.documents.length === 0;
  if (autoDiscover || !Array.isArray(body.documents) || body.documents.length !== 1) {
    return json({ok:false,error:"Exactly one controlled document must be checked per Worker request. Discover documents in the browser and submit individual document IDs.",writesPerformed:false,driveMutationsPerformed:false},400,corsHeaders(request));
  }
  const firestoreToken = await getFirestoreAdminAccessToken(env);
  let items = Array.isArray(body.documents) ? body.documents : [];
  if (autoDiscover) {
    const docs = await getFirestoreCollectionDocuments(env, "documents", firestoreToken);
    items = docs.map(record => {
      const data = firestoreDocumentToPlain(record) || {};
      const documentId = String(record.name || "").split("/").pop();
      const fileId = String(data.fileId || data.driveFileId || data.archiveFileId || data.governanceArchiveFileId || data.sourceFileId || data.primaryArchiveFileId || "").trim();
      return { documentId, fileId, title: String(data.title || data.fileName || data.reference || documentId), ...data };
    });
    const requiredId = "wiAfPSIxHLTd6MdeM04q";
    if (!items.some(item => item.documentId === requiredId)) {
      const known = await getFirestoreDocument(env, "documents/" + requiredId, firestoreToken);
      if (known?.fields) {
        const data = firestoreDocumentToPlain(known) || {};
        items.push({ documentId: requiredId, fileId: String(data.fileId || data.driveFileId || data.archiveFileId || data.governanceArchiveFileId || data.sourceFileId || data.primaryArchiveFileId || "").trim(), title: String(data.title || data.fileName || data.reference || requiredId), ...data });
      } else items.push({ documentId: requiredId, fileId: "", title: requiredId });
    }
  }
  if (!items.length) return json({ok:true,dryRun,autoDiscover,results:[],summary:{total:0,repaired:0,mismatch:0,match:0,alreadyCorrect:0,unreadable:0},writesPerformed:false,driveMutationsPerformed:false,note:"No Firestore controlled-document records were found."},200,corsHeaders(request));
  if (items.length > 250) return json({ok:false,error:"Diagnostics are limited to 250 documents per request."},400,corsHeaders(request));
  const accessToken = await getDriveAccessToken(env);
  const diagnosticFetch = async (path, options = {}) => {
    const response = await fetch("https://www.googleapis.com" + path, { ...options, headers:{Authorization:"Bearer " + accessToken, ...(options.headers || {})} });
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch { data = {raw}; }
    if (!response.ok) {
      const error = new Error(String(data?.error?.message || "Google Drive API request failed."));
      error.httpStatus = response.status;
      error.driveReason = String(data?.error?.errors?.[0]?.reason || data?.error?.status || "");
      throw error;
    }
    return data;
  };
  const results = [];
  for (const item of items) {
    const documentId = String(item?.documentId || "").trim();
    let fileId = String(item?.fileId || item?.driveFileId || item?.archiveFileId || item?.governanceArchiveFileId || item?.sourceFileId || item?.primaryArchiveFileId || "").trim();
    const title = String(item?.title || item?.fileName || item?.reference || documentId || "Untitled");
    const line = {documentId:documentId || "(missing Firestore ID)",fileId:fileId || "(missing Drive file ID)",title,status:"unreadable",reason:"",classification:"UNKNOWN"};
    try {
      if (!documentId) throw new Error("Firestore document ID is missing.");
      const record = await getFirestoreDocument(env, `documents/${cleanId(documentId)}`, firestoreToken);
      if (!record?.fields) {
        const communicationAudit = await getFirestoreDocument(env, `communicationWebsiteEdits/${cleanId(documentId)}`, firestoreToken);
        if (communicationAudit?.fields) {
          line.collectionPath = "communicationWebsiteEdits/" + documentId;
          line.classification = "NOT_A_CONTROLLED_DOCUMENT";
          line.step = "Firestore collection identification";
          line.reason = "This ID exists in communicationWebsiteEdits, not documents; it is a website-edit audit record and is not eligible for controlled-document PDF repair.";
          results.push(line);
          continue;
        }
        throw new Error("Firestore controlled-document record was not found in documents or communicationWebsiteEdits.");
      }
      const data = firestoreDocumentToPlain(record) || {};
      const registeredIds = [data.fileId,data.driveFileId,data.archiveFileId,data.governanceArchiveFileId,data.sourceFileId,data.primaryArchiveFileId].filter(Boolean).map(String);
      fileId = fileId || String(data.fileId || data.driveFileId || data.archiveFileId || data.governanceArchiveFileId || data.sourceFileId || data.primaryArchiveFileId || "").trim();
      line.fileId = fileId || "(missing Drive file ID)";
      line.collectionPath = "documents/" + documentId;
      if (!fileId) {
        line.classification="MISSING_FILE_REFERENCE"; line.step="Firestore relationship"; line.driveErrorReason="(not applicable)"; line.reason="MISSING_FILE_REFERENCE: No Drive file ID is registered on this Firestore document; no Drive request was attempted.";
      } else if (!/^[A-Za-z0-9_-]+$/.test(fileId)) {
        line.classification="INVALID_STORAGE_REFERENCE"; line.step="Firestore relationship"; line.driveErrorReason="(not applicable)"; line.reason="INVALID_STORAGE_REFERENCE: Stored file reference is not a Google Drive file ID; no Drive request was attempted.";
      } else if (!registeredIds.includes(fileId)) {
        line.classification="UNKNOWN"; line.step="Firestore document lookup"; line.driveErrorReason="(not applicable)"; line.reason="UNKNOWN at Firestore document lookup: Drive file ID " + fileId + " is not registered on Firestore document " + documentId + ".";
      } else {
        const diagnostic = await diagnoseControlledDocument({
          item:{documentId,fileId,title}, record:data,
          getMetadata:id=>diagnosticFetch(`/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,mimeType,size,description,trashed,parents,createdTime,owners,webViewLink`),
          downloadBytes:async id=>{
            const response=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(id)+"?alt=media",{headers:{Authorization:"Bearer "+accessToken}});
            if(!response.ok){let body={};try{body=await response.clone().json();}catch{}const error=new Error(String(body?.error?.message||"Google Drive content download failed."));error.httpStatus=response.status;error.driveReason=String(body?.error?.errors?.[0]?.reason||body?.error?.status||"");throw error;}
            return new Uint8Array(await response.arrayBuffer());
          }
        });
        Object.assign(line,diagnostic);
        if(diagnostic.classification!=="OK"){line.status="unreadable";line.reason=diagnostic.classification+" at "+diagnostic.step+": "+diagnostic.reason;}
        else {
          const description=parseDescription(diagnostic.driveDescription);
          if(!description?.irpaGovernance){line.status="unreadable";line.classification="DRIVE_METADATA_MISMATCH";line.step="Drive metadata validation";line.reason="DRIVE_METADATA_MISMATCH: Drive file is not marked as an IRPA governance document."; }
          else {
            const previousDocumentId=String(description.documentId||"");line.previousDescriptionDocumentId=previousDocumentId||"(missing)";
            if(previousDocumentId===documentId){line.status="match";line.classification="OK";line.reason="Drive description.documentId matches Firestore ID "+documentId+"; "+diagnostic.reason;}
            else {line.status="mismatch";line.classification="DRIVE_METADATA_MISMATCH";line.reason="DRIVE_METADATA_MISMATCH: Drive description.documentId is "+(previousDocumentId||"(missing)")+"; expected Firestore ID "+documentId+". No changes made.";}
          }
        }
      }
    } catch(error) {
      line.status="unreadable";line.classification=line.classification||"UNKNOWN";line.step=line.step||"Firestore document lookup";
      line.httpStatus=Number(error?.httpStatus||error?.status)||null;line.driveErrorReason=String(error?.driveReason||error?.code||"unknown");
      line.reason=line.classification+" at "+line.step+": "+String(error?.message||"Unknown diagnostic failure.");
    }
    results.push(line);
  }
  const summary={total:results.length,repaired:0,mismatch:results.filter(x=>x.status==="mismatch").length,match:results.filter(x=>x.status==="match").length,alreadyCorrect:results.filter(x=>x.status==="match").length,unreadable:results.filter(x=>x.status==="unreadable").length};
  return json({ok:true,dryRun,autoDiscover,results,summary,writesPerformed:false,driveMutationsPerformed:false,note:"Read-only diagnostic: no Firestore or Drive documents were modified."},200,corsHeaders(request));
}

async function controlledDocumentUploadPolicyCheck(request, env) {
  let step = "Firebase authentication";
  try {
    const claims = await authenticateFirebaseRequest(request, env);
    step = "Resolve active institutional profile";
    const { memberRecord, employeeRecord } = await getInstitutionalProfileForUser(env, claims, claims.token);
    const adminRecord = await getFirestoreDocument(env, `adminProfiles/${claims.user_id}`, claims.token);
    if (!memberRecord && !employeeRecord && !adminRecord?.fields?.active?.booleanValue) {
      return json({ ok: false, step, error: "An active IRPA member, employee or administrator profile is required for controlled document upload policy checks." }, 403, corsHeaders(request));
    }
    step = "Validate upload policy (no upload)";
    const data = await request.json();
    const contentType = String(data.contentType || "application/pdf").toLowerCase();
    const fileSize = Number(data.fileSize || 0);
    const archiveCategory = String(data.archiveCategory || "Administrative Documents").trim();
    const classification = String(data.classification || "Public").trim();
    const documentType = String(data.documentType || "").trim();
    const allowedCategories = ["Finance Documents","Procurement Documents","Governance Documents","Administrative Documents","Administrator Documents","Research Documents","Policies and Strategic Plans"];
    const allowedClassifications = ["Public","Internal","Confidential","Restricted"];
    const problems = [];
    if (isResearchArchiveRequest(documentType, archiveCategory) &&
        !isActiveResearchArchiveAuthority(memberRecord, employeeRecord, adminRecord)) {
      problems.push("Research Archive upload authority is required.");
    }
    if (isResearchArchiveRequest(documentType, archiveCategory) && classification === "Public") {
      problems.push("Research Archive documents cannot be classified as Public.");
    }
    if (!ALLOWED_CONTENT_TYPES.has(contentType)) problems.push("Unsupported content type.");
    if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_BYTES) problems.push("File size must be between 1 byte and 10 MB.");
    if (!allowedCategories.includes(archiveCategory)) problems.push("Invalid document archive category.");
    if (!allowedClassifications.includes(classification)) problems.push("Invalid document access classification.");
    return json({ ok: problems.length === 0, step, policyAllowed: problems.length === 0, problems, checked: { contentType, fileSize, archiveCategory, classification }, writesPerformed: false, driveUploadPerformed: false, firebaseProjectId: getFirebaseProjectId(env) }, problems.length ? 400 : 200, corsHeaders(request));
  } catch (error) {
    return json({ ok: false, step, error: step + " failed: " + String(error?.message || error).slice(0, 240), writesPerformed: false, driveUploadPerformed: false }, Number(error?.status) || 500, corsHeaders(request));
  }
}


function firestoreRestValue(value) {
  if (value === null || value === undefined) return {nullValue:null};
  if (typeof value === "boolean") return {booleanValue:value};
  if (typeof value === "number") return Number.isInteger(value) ? {integerValue:String(value)} : {doubleValue:value};
  if (Array.isArray(value)) return {arrayValue:{values:value.map(firestoreRestValue)}};
  if (typeof value === "object") return {mapValue:{fields:Object.fromEntries(Object.entries(value).map(([key,item])=>[key,firestoreRestValue(item)]))}};
  return {stringValue:String(value)};
}

async function registerControlledDocumentRecord(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const {memberRecord,employeeRecord} = await getInstitutionalProfileForUser(env,claims);
  const adminToken = await getFirestoreAdminAccessToken(env);
  const adminRecord = await getFirestoreDocument(env,"adminProfiles/"+claims.user_id,adminToken);
  const isAdmin = adminRecord?.fields?.active?.booleanValue===true && adminRecord?.fields?.role?.stringValue==="Administrator";
  if (!memberRecord && !employeeRecord && !isAdmin) return json({ok:false,error:"An active IRPA member, employee or administrator profile is required."},403,corsHeaders(request));
  const selectedSessionId=String(request.headers.get("x-irpa-access-session")||"").trim();
  let officeContext=null;
  if(selectedSessionId){
    if(!officeDocumentUploadEnabled(env))return json({ok:false,code:"OFFICE_OWNERSHIP_DISABLED",error:"Office-owned document registration is not enabled; no administrator or personal-profile fallback was used."},409,corsHeaders(request));
    officeContext=await resolveSignatureOfficeContext(request,env,claims,adminToken);
  }
  const data = await request.json();
  const documentId = cleanId(data.documentId||"");
  const supplied = data.documentPayload && typeof data.documentPayload==="object" ? data.documentPayload : null;
  if (!documentId || !supplied) return json({ok:false,error:"STEP Firestore documents record: document ID and record payload are required."},400,corsHeaders(request));
  if (String(supplied.uploadedByUid||"")!==String(claims.user_id||"") || !Array.isArray(supplied.authorizedUids) || !supplied.authorizedUids.includes(claims.user_id)) {
    return json({ok:false,error:"STEP Firestore documents record: uploader identity and self-authorization must match the authenticated user."},403,corsHeaders(request));
  }
  if (isResearchArchiveRequest(supplied.documentType, supplied.archiveCategory) &&
      !isActiveResearchArchiveAuthority(memberRecord, employeeRecord, adminRecord)) {
    return json({ok:false,error:"Research Archive upload authority is required."},403,corsHeaders(request));
  }
  if (isResearchArchiveRequest(supplied.documentType, supplied.archiveCategory) &&
      String(supplied.classification || "") === "Public") {
    return json({ok:false,error:"Research Archive documents cannot be classified as Public."},403,corsHeaders(request));
  }
  if (supplied.status!=="Draft" || supplied.authorizationStatus!=="Draft") return json({ok:false,error:"STEP Firestore documents record: initial controlled documents must remain Draft."},400,corsHeaders(request));
  const driveFileId = String(supplied.fileId||supplied.driveFileId||supplied.archiveFileId||"").trim();
  const archiveFolderId = String(supplied.archiveFolderId||"").trim();
  if (!/^[A-Za-z0-9_-]+$/.test(driveFileId) || !/^[A-Za-z0-9_-]+$/.test(archiveFolderId)) return json({ok:false,error:"STEP Drive file verification: a valid Google Drive file ID and archive destination folder ID are required; URI schemes and local/emergency references are not accepted."},400,corsHeaders(request));
  const driveToken = await getDriveAccessToken(env);
  const driveFile = await driveFetch(env,driveToken,"/drive/v3/files/"+encodeURIComponent(driveFileId)+"?fields=id,name,parents,description,trashed");
  let driveDescription = {};
  try { driveDescription = JSON.parse(driveFile.description||"{}"); } catch {}
  if (driveFile.trashed || String(driveFile.id||"")!==driveFileId || String(driveDescription.documentId||"")!==documentId || String(driveDescription.uploadedByUid||"")!==String(claims.user_id||"") || !Array.isArray(driveFile.parents) || !driveFile.parents.includes(archiveFolderId) || (officeContext && (String(driveDescription.ownerProfileId||"")!==officeContext.officeProfileId || String(driveDescription.ownerProfileFolderId||"")!==officeContext.ownerProfileFolderId))) {
    return json({ok:false,error:"STEP Drive file verification: Drive file ownership, document ID, or archive destination did not match the authenticated upload."},403,corsHeaders(request));
  }
  const gate = await getFirestoreDocument(env,"systemSettings/actualDataAccess",adminToken);
  const gateFields = gate?.fields||{};
  const actualOpen = gateFields.enabled?.booleanValue===true && gateFields.status?.stringValue==="OPEN" && gateFields.finalTestsAttested?.booleanValue===true;
  const requestedEnvironment = String(data.dataEnvironment||"TRIAL").toUpperCase();
  const recordOrigin = actualOpen && requestedEnvironment==="ACTUAL" && String(supplied.recordOrigin||"").toUpperCase()==="PRODUCTION" ? "PRODUCTION" : "TRIAL";
  const officeAttribution=officeContext?resolveDocumentOfficeAttribution({enabled:true,authenticatedUid:claims.user_id,selectedAuthority:officeContext.session.authorityRole,authorityVerification:officeContext.verification,officeProfileId:officeContext.officeProfileId}):null;
  const record = {...supplied,...(officeAttribution?{ownerProfileId:officeAttribution.ownerProfileId,profileId:officeAttribution.ownerProfileId,ownerProfileFolderId:officeContext.ownerProfileFolderId,ownerAuthorityRole:officeAttribution.ownerAuthorityRole,ownerAuthorityCapacity:officeAttribution.ownerAuthorityCapacity,ownerAuthorityDelegationId:officeAttribution.ownerAuthorityDelegationId||null,ownerAuthoritySourceCollection:officeAttribution.ownerAuthoritySourceCollection,ownerAuthoritySourceRecordId:officeAttribution.ownerAuthoritySourceRecordId,ownerAttributionRuleVersion:officeAttribution.ownerAttributionRuleVersion}:{}),recordOrigin,trialData:recordOrigin==="TRIAL",isTrial:recordOrigin==="TRIAL",createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
  const path = "documents/"+documentId;
  const existing = await getFirestoreDocument(env,path,adminToken);
  if (existing) return json({ok:false,error:"STEP Firestore documents record: this document ID is already registered."},409,corsHeaders(request));
  const fields = Object.fromEntries(Object.entries(record).filter(([,value])=>value!==undefined).map(([key,value])=>[key,firestoreRestValue(value)]));
  await updateFirestoreDocument(env,path,adminToken,fields,Object.keys(fields));
  const persisted = await getFirestoreDocument(env,path,adminToken);
  if (!persisted?.fields) return json({ok:false,error:"STEP Firestore documents record: Worker write completed but record verification failed."},502,corsHeaders(request));
  return json({ok:true,documentId,recordOrigin,trial:recordOrigin==="TRIAL"},201,corsHeaders(request));
}

async function uploadControlledDocument(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const { memberRecord, employeeRecord } = await getInstitutionalProfileForUser(env, claims, claims.token);
  const adminRecord = await getFirestoreDocument(env, `adminProfiles/${claims.user_id}`, claims.token);
  if (!memberRecord && !employeeRecord && !adminRecord?.fields?.active?.booleanValue) {
    return json({ok:false,error:"An active IRPA member, employee or administrator profile is required for controlled document upload."},403,corsHeaders(request));
  }
  const selectedSessionId=String(request.headers.get("x-irpa-access-session")||"").trim();
  let officeContext=null;
  if(selectedSessionId){
    if(!officeDocumentUploadEnabled(env))return json({ok:false,code:"OFFICE_OWNERSHIP_DISABLED",error:"Office-owned document upload is not enabled; no administrator or personal-profile fallback was used."},409,corsHeaders(request));
    officeContext=await resolveSignatureOfficeContext(request,env,claims);
  }
  const data = await request.json();
  const fileName = cleanName(data.fileName || "IRPA-governance-document.pdf");
  const contentType = String(data.contentType || "application/pdf").toLowerCase();
  const fileSize = Number(data.fileSize || 0);
  const base64 = String(data.base64 || "");
  const title = cleanName(data.title || fileName.replace(/\.pdf$/i, ""));
  const reference = cleanName(data.reference || "");
  const documentId = cleanId(data.documentId || "");
  if (!documentId) return json({ok:false,error:"STEP upload-controlled-document: the final Firestore document ID is required before Drive upload."},400,corsHeaders(request));
  const documentType = cleanName(data.documentType || "Governance Document");
  const archiveCategory = String(data.archiveCategory || "Administrative Documents").trim();
  const classification = String(data.classification || "Public").trim();
  const governanceArchive = data.governanceArchive !== false && /governance/i.test(documentType);

  if (isResearchArchiveRequest(documentType, archiveCategory) &&
      !isActiveResearchArchiveAuthority(memberRecord, employeeRecord, adminRecord)) {
    return json({ok:false,error:"Research Archive upload authority is required."},403,corsHeaders(request));
  }
  if (isResearchArchiveRequest(documentType, archiveCategory) && classification === "Public") {
    return json({ok:false,error:"Research Archive documents cannot be classified as Public."},403,corsHeaders(request));
  }

  const allowedCategories = ["Finance Documents","Procurement Documents","Governance Documents","Administrative Documents","Administrator Documents","Research Documents","Policies and Strategic Plans"];
  const allowedClassifications = ["Public","Internal","Confidential","Restricted"];
  if (!allowedCategories.includes(archiveCategory)) return json({ok:false,error:"Invalid document archive category."},400,corsHeaders(request));
  if (!allowedClassifications.includes(classification)) return json({ok:false,error:"Invalid document access classification."},400,corsHeaders(request));
  if (!ALLOWED_CONTENT_TYPES.has(contentType)) return json({ok:false,error:"This document format is not supported for controlled-document routing."},400,corsHeaders(request));
  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_BYTES) return json({ok:false,error:"Uploaded documents must not exceed 10 MB."},400,corsHeaders(request));

  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  if (bytes.length !== fileSize) return json({ok:false,error:"Uploaded document size could not be verified."},400,corsHeaders(request));

  const accessToken = await getDriveAccessToken(env);
  const rootId = officeContext ? officeContext.ownerProfileFolderId : await findOrCreateFolder(env, accessToken, getDriveRootFolderName(env));

  const archiveRootId = await findOrCreateFolder(env, accessToken, "Document Archives", rootId, {
    irpaGovernanceArchive:true,
    purpose:"Controlled Document Archives"
  });
  const categoryId = await findOrCreateFolder(env, accessToken, archiveCategory, archiveRootId, {
    irpaGovernanceArchive:true,
    archiveCategory,
    purpose:"Controlled Document Category"
  });
  const classificationId = await findOrCreateFolder(env, accessToken, classification, categoryId, {
    irpaGovernanceArchive:true,
    archiveCategory,
    classification,
    purpose:"Controlled Document Classification"
  });
  const folderName = `IRPA-DOC-${documentId}`;
  const categoryFolderId = await findOrCreateFolder(env, accessToken, folderName, classificationId, {
    irpaGovernanceArchive:true,
    purpose:"Controlled Document",
    documentId,
    documentUid:documentId,
    documentTitle:title,
    documentReference:reference,
    archiveCategory,
    classification,
    publicAccess:classification==="Public" && !officeContext
  });
  if (classification==="Public" && !officeContext) await ensureAnyoneReaderPermission(env,accessToken,categoryFolderId);

  let governanceRootId = null;
  let governanceClassificationId = null;
  let governanceFolderId = null;
  if (governanceArchive) {
    governanceRootId = await findOrCreateFolder(env, accessToken, "Board of Directors Governance Archive", rootId, {
      irpaGovernanceArchive:true,
      irpaBoardGovernanceArchive:true,
      purpose:"Board of Directors Governance Documents"
    });
    governanceClassificationId = await findOrCreateFolder(env, accessToken, classification, governanceRootId, {
      irpaGovernanceArchive:true,
      irpaBoardGovernanceArchive:true,
      classification,
      purpose:"Board of Directors Governance Classification"
    });
    governanceFolderId = await findOrCreateFolder(env, accessToken, folderName, governanceClassificationId, {
      irpaGovernanceArchive:true,
      irpaBoardGovernanceArchive:true,
      purpose:"Board of Directors Governance Document",
      documentId,
      documentUid:documentId,
      documentTitle:title,
      documentReference:reference,
      archiveCategory,
      classification
    });
    if (classification==="Public" && !officeContext) await ensureAnyoneReaderPermission(env,accessToken,governanceFolderId);
  }

  const uploadToFolder = async (folderId, purposeLabel, archiveChannel) => {
    const metadata = {
      name:fileName,
      parents:[folderId],
      mimeType:contentType,
      description:JSON.stringify({
        irpaGovernance:true,
        irpaBoardGovernanceArchive:archiveChannel==="Board of Directors Governance Archive",
        uploadedByUid:claims.user_id,
        purpose:purposeLabel,
        documentId,
        documentUid:documentId,
        documentTitle:title,
        documentReference:reference,
        archiveCategory,
        classification,
        archiveChannel,
        ...(officeContext?{ownerProfileId:officeContext.officeProfileId,ownerProfileFolderId:officeContext.ownerProfileFolderId}: {})
      })
    };
    const boundary=`irpa-${crypto.randomUUID()}`;
    const body=buildMultipartBody(boundary,metadata,bytes,contentType);
    const response=await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,createdTime,parents",{
      method:"POST",
      headers:{Authorization:`Bearer ${accessToken}`,"Content-Type":`multipart/related; boundary=${boundary}`},
      body
    });
    const result=await response.json();
    if(!response.ok) throw new Error(result.error?.message || `Google Drive upload failed for ${archiveChannel}.`);
    const metadataPath = `/drive/v3/files/${encodeURIComponent(result.id)}?fields=id,description`;
    let stored = await driveFetch(env, accessToken, metadataPath);
    let storedDescription = parseDescription(stored.description);
    if (String(storedDescription.documentId || "") !== documentId) {
      storedDescription = {...storedDescription,irpaGovernance:true,documentId,documentUid:documentId};
      await driveFetch(env, accessToken, metadataPath, {method:"PATCH",body:JSON.stringify({description:JSON.stringify(storedDescription)})});
      stored = await driveFetch(env, accessToken, metadataPath);
      storedDescription = parseDescription(stored.description);
    }
    if (String(storedDescription.documentId || "") !== documentId) throw new Error("Controlled upload failed metadata verification: expected Drive description.documentId " + documentId + " but found " + String(storedDescription.documentId || "(missing)") + ".");
    return {
      fileId:result.id,
      fileName:result.name,
      fileSize:Number(result.size||fileSize),
      webViewLink:result.webViewLink||`https://drive.google.com/file/d/${result.id}/view`,
      folderId,
      archiveChannel,
      ...(officeContext?{ownerProfileId:officeContext.officeProfileId,ownerProfileFolderId:officeContext.ownerProfileFolderId}: {})
    };
  };

  const categoryFile=await uploadToFolder(categoryFolderId,"Controlled Documents",archiveCategory);
  const governanceFile=governanceFolderId
    ? await uploadToFolder(governanceFolderId,"Board of Directors Governance Documents","Board of Directors Governance Archive")
    : null;

  return json({
    ok:true,
    documentId,
    fileName,
    fileSize,
    storageProvider:"Google Drive",
    categoryArchive:{
      archiveRootId,
      categoryId,
      classificationId,
      folderId:categoryFolderId,
      archiveCategory,
      classification,
      archivePath:`${officeContext?"Office Profile":"IRPA Governance System"}/Document Archives/${archiveCategory}/${classification}/${folderName}`,
      archiveUidLink:`https://drive.google.com/drive/folders/${encodeURIComponent(categoryFolderId)}`,
      file:categoryFile
    },
    ...(officeContext?{ownerProfileId:officeContext.officeProfileId,ownerProfileFolderId:officeContext.ownerProfileFolderId}: {}),
    governanceArchive:governanceFile ? {
      rootId:governanceRootId,
      classificationId:governanceClassificationId,
      folderId:governanceFolderId,
      archivePath:`${officeContext?"Office Profile":"IRPA Governance System"}/Board of Directors Governance Archive/${classification}/${folderName}`,
      archiveUidLink:`https://drive.google.com/drive/folders/${encodeURIComponent(governanceFolderId)}`,
      file:governanceFile
    } : null
  },200,corsHeaders(request));
}

function communicationMediaRoleValues(record){
  if(!record)return [];
  return [record.role,record.title,record.position,record.departmentalRole,record.boardPosition,record.unit,record.unitName,...(Array.isArray(record.roles)?record.roles:[]),...(Array.isArray(record.assignedRoles)?record.assignedRoles:[]),...(Array.isArray(record.selectedRoles)?record.selectedRoles:[]),...(Array.isArray(record.roleAssignments)?record.roleAssignments:[])]
    .filter(Boolean).flatMap(value=>String(value).split(",").map(value=>value.trim()).filter(Boolean));
}
async function authorizeCommunicationMediaDownload(env,claims){
  const email=String(claims.email||"").trim().toLowerCase();
  const [adminRaw,memberRaw,employeeRaw]=await Promise.all([
    getFirestoreDocument(env,"adminProfiles/"+claims.user_id,claims.token).catch(()=>null),
    getFirestoreDocument(env,"members/"+claims.user_id,claims.token).catch(()=>null),
    getFirestoreDocument(env,"employees/"+claims.user_id,claims.token).catch(()=>null)
  ]);
  const admin=firestoreDocumentToPlain(adminRaw);
  const member=firestoreDocumentToPlain(memberRaw);
  const employee=firestoreDocumentToPlain(employeeRaw);
  if(email==="irpa2412@gmail.com"||admin?.active===true)return true;
  const allowed=["Communications Officer","Communications Manager","Media Officer","Public Relations Officer","Executive Director","Director Outreach","Outreach Director","Director Community Development","Community Development Director","Administrator"];
  const roles=[...new Set([...communicationMediaRoleValues(member),...communicationMediaRoleValues(employee)])];
  const active=Boolean((member && (["Active","Activated"].includes(String(member.status||"")) || member?.registrationStatus==="Activated")) || (employee && (["Active","Activated"].includes(String(employee.status||"")) || employee?.employmentStatus==="Active")));
  return Boolean(active&&roles.some(role=>allowed.includes(role)));
}

async function authorizePersonnelArchiveManager(env,claims,recordType,recordId,subjectUid,subjectEmail){
  const type=String(recordType||"").trim().toUpperCase();
  if(!["EMPLOYEE","BOARD_MEMBER"].includes(type))return{allowed:false,reason:"A valid personnel record type is required."};
  const uid=String(claims?.user_id||"").trim();
  const email=String(claims?.email||"").trim().toLowerCase();
  if(!uid)return{allowed:false,reason:"Authenticated institutional identity is required."};
  const adminToken=await getFirestoreAdminAccessToken(env);
  const [adminRaw,actorProfiles,targetRaw]=await Promise.all([
    getFirestoreDocument(env,"adminProfiles/"+uid,adminToken).catch(()=>null),
    getInstitutionalProfileForUser(env,claims,adminToken).catch(()=>({memberRecord:null,employeeRecord:null})),
    getFirestoreDocument(env,(type==="EMPLOYEE"?"employees/":"members/")+String(recordId||""),adminToken).catch(()=>null)
  ]);
  if(!targetRaw)return{allowed:false,reason:"The target institutional register record was not found."};
  const admin=firestoreDocumentToPlain(adminRaw)||{};
  const actor=[firestoreDocumentToPlain(actorProfiles.memberRecord),firestoreDocumentToPlain(actorProfiles.employeeRecord)].filter(Boolean);
  const target=firestoreDocumentToPlain(targetRaw)||{};
  const roles=actor.flatMap(p=>[p.role,...(p.roles||[]),...(p.assignedRoles||[]),...(p.selectedRoles||[]),...(p.roleAssignments||[])])
    .filter(Boolean).flatMap(v=>String(v).split(",").map(x=>x.trim().toLowerCase()));
  const active=actor.some(p=>[p.status,p.employmentStatus,p.registrationStatus].some(v=>["active","activated"].includes(String(v||"").toLowerCase())));
  const isAdmin=claims.admin===true||admin.active===true||email===String(env.AUTHORIZED_DRIVE_EMAIL||"").trim().toLowerCase();
  const executive=roles.includes("executive director");
  const allowedRole=type==="EMPLOYEE"
    ? roles.some(r=>["director of finance and administration","director finance and administration","dfa","director human resources","hr manager","hr officer"].includes(r))||executive
    : roles.some(r=>["board secretary","secretary to the board"].includes(r))||executive;
  const targetUid=String(target.uid||"").trim();
  const targetEmail=String(target.email||"").trim().toLowerCase();
  if(!targetUid)return{allowed:false,reason:"The authoritative institutional register does not yet contain a verified Firebase Authentication UID. Reconcile the registered identity before provisioning an administrative archive."};
  if(subjectUid&&String(subjectUid).trim()!==targetUid)return{allowed:false,reason:"The requested subject UID does not match the authoritative institutional register."};
  if(subjectEmail&&targetEmail&&String(subjectEmail).trim().toLowerCase()!==targetEmail)return{allowed:false,reason:"The requested subject email does not match the authoritative institutional register."};
  if(uid===targetUid||(email&&email===targetEmail))return{allowed:false,reason:"Profile owners cannot administer their own administrative profile or archive."};
  if(!isAdmin&&(!active||!allowedRole))return{allowed:false,reason:type==="EMPLOYEE"?"HR records custodian authorization is required.":"Board Secretary authorization is required."};
  if(type==="BOARD_MEMBER"&&!(target.boardMember===true||target.role==="Board Member"||target.boardPosition))return{allowed:false,reason:"The selected record is not a Board Member register entry."};
  if(type==="EMPLOYEE"&&(target.boardMember===true||target.role==="Board Member"||target.boardPosition))return{allowed:false,reason:"A Board Member record cannot be stored in the employee HR archive."};
  
  return{allowed:true,uid,adminToken,target};
}

async function provisionAdministrativePersonnelArchive(request,env){
  const claims=await authenticateFirebaseRequest(request,env);
  const data=await request.json();
  const recordType=String(data.recordType||"").trim().toUpperCase();
  const recordId=cleanId(data.recordId||"");
  if(!recordId)return json({ok:false,error:"An employee or Board Member register record ID is required."},400,corsHeaders(request));
  const subjectUid=String(data.subjectUid||"").trim();
  if(!subjectUid)return json({ok:false,error:"A verified registered Firebase Authentication UID is required; register document IDs are not identity UIDs."},400,corsHeaders(request));
  const subjectEmail=String(data.subjectEmail||"").trim().toLowerCase();
  const authz=await authorizePersonnelArchiveManager(env,claims,recordType,recordId,subjectUid,subjectEmail);
  if(!authz.allowed)return json({ok:false,error:authz.reason},403,corsHeaders(request));
  const accessToken=await getDriveAccessToken(env);
  const rootId=await findOrCreateFolder(env,accessToken,getDriveRootFolderName(env));
  const archiveRoot=await findOrCreateFolder(env,accessToken,"HR Google Drive Archive",rootId,{irpaPersonnelArchiveRoot:true,purpose:"IRPA Administrative Personnel Archives",archiveAccess:"Restricted"});
  const categoryName=recordType==="EMPLOYEE"?"Employees":"Board Members";
  const custodian=recordType==="EMPLOYEE"?"Director of Finance and Administration (interim HR custodian)":"Board Secretary";
  const categoryId=await findOrCreateFolder(env,accessToken,categoryName,archiveRoot,{irpaPersonnelArchiveCategory:true,recordType,archiveAccess:"Restricted",custodian});
  const registrationNumber=cleanName(data.registrationNumber||recordId);
  const folderName="IRPA-"+(recordType==="EMPLOYEE"?"EMP-":"BOARD-")+cleanName(registrationNumber)+"-"+recordId;
  const folderId=await findOrCreateFolder(env,accessToken,folderName,categoryId,{
    irpaPersonnelArchive:true,purpose:"IRPA Administrative Personnel Archive",recordType,recordId,
    subjectUid,subjectEmail,displayName:cleanName(data.displayName||registrationNumber),
    custodian,
    archiveAccess:"Restricted",profileOwnerSharing:false
  });
  const folder=await driveFetch(env,accessToken,"/drive/v3/files/"+encodeURIComponent(folderId)+"?fields=id,name,mimeType,description,trashed,parents");
  const desc=parseDescription(folder.description);
  if(folder.mimeType!=="application/vnd.google-apps.folder"||folder.trashed||desc.irpaPersonnelArchive!==true||desc.recordType!==recordType||String(desc.recordId)!==recordId||String(desc.subjectUid)!==subjectUid||!(folder.parents||[]).includes(categoryId))return json({ok:false,error:"The restricted personnel archive folder failed ownership and classification verification."},409,corsHeaders(request));
  return json({ok:true,recordType,recordId,folderId,folderName,archivePath:getDriveRootFolderName(env)+"/HR Google Drive Archive/"+categoryName+"/"+folderName,storageProvider:"Google Drive",custodian:desc.custodian,profileOwnerSharing:false},200,corsHeaders(request));
}

async function provisionCommunicationMediaArchive(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  if (!(await authorizeCommunicationMediaDownload(env, claims))) {
    return json({ok:false,error:"Your registered IRPA role does not permit communications media archive administration."},403,corsHeaders(request));
  }
  const accessToken = await getDriveAccessToken(env);
  const rootId = await findOrCreateFolder(env, accessToken, getDriveRootFolderName(env));
  const archiveId = await findOrCreateFolder(env, accessToken, "Communication and Media Archive", rootId, {
    irpaCommunicationMediaArchive:true,
    irpaGovernanceArchive:true,
    purpose:"IRPA Communication and Media Archive",
    archiveVersion:1
  });
  const folder = await driveFetch(env, accessToken, `/drive/v3/files/${encodeURIComponent(archiveId)}?fields=id,name,mimeType,description,trashed,webViewLink`);
  const description = parseDescription(folder.description);
  if (folder.mimeType !== "application/vnd.google-apps.folder" || folder.trashed || description.irpaCommunicationMediaArchive !== true || description.purpose !== "IRPA Communication and Media Archive") {
    return json({ok:false,error:"The Communication and Media Archive could not be verified. No media was uploaded."},409,corsHeaders(request));
  }
  return json({ok:true,archiveName:folder.name,folderId:folder.id,archivePath:getDriveRootFolderName(env)+"/Communication and Media Archive",storageProvider:"Google Drive"},200,corsHeaders(request));
}

async function provisionResearchKnowledgeArchive(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const email = String(claims.email || "").trim().toLowerCase();
  const authorisedEmail = String(env.AUTHORIZED_DRIVE_EMAIL || "").trim().toLowerCase();
  let authorised = claims.admin === true || Boolean(authorisedEmail && email === authorisedEmail);

  if (!authorised) {
    const employeeRaw = await getFirestoreDocument(env, "employees/" + claims.user_id, claims.token);
    const employee = firestoreDocumentToPlain(employeeRaw) || {};
    const department = String(employee.department || "").trim().toLowerCase();
    const active = ["Active", "Activated"].includes(String(employee.status || "")) ||
      employee.employmentStatus === "Active" || employee.registrationStatus === "Activated";
    const researchDepartments = new Set([
      "research", "research department", "research & knowledge",
      "research and knowledge", "research, statistics and knowledge",
      "research, statistics and knowledge department"
    ]);
    authorised = active && researchDepartments.has(department);
  }

  if (!authorised) {
    return json({ok:false,error:"Active Research Department membership or administrator authorization is required to provision the Research and Knowledge Archive."},403,corsHeaders(request));
  }

  const accessToken = await getDriveAccessToken(env);
  const rootName = getDriveRootFolderName(env);
  const rootId = await findOrCreateFolder(env, accessToken, rootName);
  const archiveName = "Research and Knowledge Archive";
  const archiveId = await findOrCreateFolder(env, accessToken, archiveName, rootId, {
    irpaResearchKnowledgeArchive: true,
    irpaGovernanceArchive: true,
    purpose: "IRPA Research and Knowledge Archive",
    archiveVersion: 1,
    archiveAccess: "Restricted",
    createdForDepartment: "Research, Statistics and Knowledge"
  });
  let archiveMetadata = await driveFetch(env, accessToken, "/drive/v3/files/" + encodeURIComponent(archiveId) + "?fields=id,name,mimeType,description,trashed,webViewLink,parents");
  let archiveDescription = parseDescription(archiveMetadata.description);
  const researchDepartmentOwner = "Research, Statistics and Knowledge Department";
  if (archiveMetadata.mimeType === "application/vnd.google-apps.folder" && !archiveMetadata.trashed &&
      archiveDescription.irpaResearchKnowledgeArchive === true &&
      archiveDescription.purpose === "IRPA Research and Knowledge Archive" &&
      (archiveDescription.createdForDepartment !== researchDepartmentOwner ||
       archiveDescription.departmentOwner !== researchDepartmentOwner ||
       archiveDescription.archiveOwnershipType !== "Department")) {
    const correctedDescription = {
      ...archiveDescription,
      irpaResearchKnowledgeArchive: true,
      irpaGovernanceArchive: true,
      purpose: "IRPA Research and Knowledge Archive",
      createdForDepartment: researchDepartmentOwner,
      departmentOwner: researchDepartmentOwner,
      archiveOwnershipType: "Department",
      archiveAccess: "Restricted"
    };
    await driveFetch(env, accessToken, "/drive/v3/files/" + encodeURIComponent(archiveId), {
      method: "PATCH",
      body: JSON.stringify({description: JSON.stringify(correctedDescription)})
    });
    archiveMetadata = await driveFetch(env, accessToken, "/drive/v3/files/" + encodeURIComponent(archiveId) + "?fields=id,name,mimeType,description,trashed,webViewLink,parents");
    archiveDescription = parseDescription(archiveMetadata.description);
  }
  if (archiveMetadata.mimeType !== "application/vnd.google-apps.folder" || archiveMetadata.trashed ||
      archiveDescription.irpaResearchKnowledgeArchive !== true ||
      archiveDescription.purpose !== "IRPA Research and Knowledge Archive" ||
      archiveDescription.createdForDepartment !== researchDepartmentOwner ||
      archiveDescription.departmentOwner !== researchDepartmentOwner ||
      archiveDescription.archiveOwnershipType !== "Department" ||
      !(Array.isArray(archiveMetadata.parents) && archiveMetadata.parents.includes(rootId))) {
    return json({ok:false,error:"The Research and Knowledge Archive folder could not be verified as owned by the Research, Statistics and Knowledge Department. No research files were uploaded."},409,corsHeaders(request));
  }

  const folderPolicies = [
    {name:"Approved Research Releases", classification:"Internal", purpose:"Approved summaries, findings, briefs and recommendations cleared for cross-portal publication"},
    {name:"Research Reports and Publications", classification:"Confidential", purpose:"Research reports, manuscripts and publications managed by the Research Department"},
    {name:"Restricted Research Datasets", classification:"Restricted", purpose:"Raw datasets and unpublished study materials restricted to authorized Research Department staff"},
    {name:"Supporting Evidence and Source Records", classification:"Restricted", purpose:"Evidence, source records and supporting materials with restricted access"},
    {name:"Research Information Access Requests", classification:"Confidential", purpose:"Documented requests, decisions and approvals for additional research information"}
  ];
  const folders = [];
  for (const policy of folderPolicies) {
    const folderId = await findOrCreateFolder(env, accessToken, policy.name, archiveId, {
      irpaResearchKnowledgeArchive: true,
      irpaGovernanceArchive: true,
      purpose: policy.purpose,
      researchArchiveCategory: policy.name,
      classification: policy.classification,
      archiveAccess: "Restricted"
    });
    const metadata = await driveFetch(env, accessToken, "/drive/v3/files/" + encodeURIComponent(folderId) + "?fields=id,name,mimeType,description,trashed,parents");
    const description = parseDescription(metadata.description);
    if (metadata.mimeType !== "application/vnd.google-apps.folder" || metadata.trashed ||
        description.irpaResearchKnowledgeArchive !== true ||
        description.researchArchiveCategory !== policy.name ||
        !(Array.isArray(metadata.parents) && metadata.parents.includes(archiveId))) {
      return json({ok:false,error:"Research archive subfolder verification failed for " + policy.name + "."},409,corsHeaders(request));
    }
    folders.push({name:metadata.name,folderId:metadata.id,classification:policy.classification,archiveAccess:"Restricted"});
  }

  return json({
    ok:true,
    provider:"Google Drive",
    archiveName,
    folderId:archiveId,
    archivePath:rootName + "/" + archiveName,
    archiveUidLink:"https://drive.google.com/drive/folders/" + encodeURIComponent(archiveId),
    archiveAccess:"Restricted",
    folders
  },200,corsHeaders(request));
}

async function download(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const data = await request.json();
  const fileId = String(data.fileId || "").trim();
  if (!fileId) return json({ ok: false, error: "Google Drive file ID is required." }, 400, corsHeaders(request));

  let personnelAuthorized=false;
  let personnelFolderId="";
  let personnelSubjectUid="";
  if(data.personnelProfileId&&data.personnelDocumentId){
    const adminToken=await getFirestoreAdminAccessToken(env);
    const profileRaw=await getFirestoreDocument(env,"administrativeProfiles/"+cleanId(data.personnelProfileId),adminToken);
    const documentRaw=await getFirestoreDocument(env,"administrativeProfileDocuments/"+cleanId(data.personnelDocumentId),adminToken);
    const profile=firestoreDocumentToPlain(profileRaw)||{};
    const personnelDoc=firestoreDocumentToPlain(documentRaw)||{};
    personnelFolderId=String(profile.archiveFolderId||"");
    personnelSubjectUid=String(profile.subjectUid||"");
    const authz=profileRaw?await authorizePersonnelArchiveManager(env,claims,profile.recordType,profile.subjectRecordId,profile.subjectUid,profile.subjectEmail):{allowed:false};
    personnelAuthorized=Boolean(authz.allowed&&profile.id!==claims.user_id&&profile.archiveFolderId&&personnelDoc.profileId===data.personnelProfileId&&personnelDoc.fileId===fileId&&personnelDoc.subjectUid===profile.subjectUid&&personnelDoc.recordType===profile.recordType);
    if(!personnelAuthorized)return json({ok:false,error:"Administrative personnel archive download authorization failed."},403,corsHeaders(request));
  }

  let controlledDocument = null;
  let controlledDocumentFields = {};
  let controlledAdmin = false;
  if (data.documentId) {
    const recordId = cleanId(data.documentId);
    controlledDocument = await getFirestoreDocument(env, `documents/${recordId}`, await getFirestoreAdminAccessToken(env));
    controlledDocumentFields = controlledDocument?.fields || {};
    const storedDriveId = String(controlledDocumentFields.driveFileId?.stringValue || controlledDocumentFields.fileId?.stringValue || "");
    const admin = await getFirestoreDocument(env, `adminProfiles/${claims.user_id}`, await getFirestoreAdminAccessToken(env));
    controlledAdmin = Boolean(admin?.fields?.active?.booleanValue) && String(admin?.fields?.role?.stringValue || "") === "Administrator";
    const allowed = controlledDocument && storedDriveId === fileId && (
      controlledAdmin || String(controlledDocumentFields.ownerUid?.stringValue || "") === claims.user_id ||
      firestoreStringArray(controlledDocumentFields.authorizedUids).includes(claims.user_id)
    );
    if (!allowed) return json({ok:false,error:"Controlled document authorization failed (failedCondition=document_record_or_file_relationship, documentId="+recordId+", documents.fileId="+String(controlledDocumentFields.fileId?.stringValue||"missing")+", documents.driveFileId="+String(controlledDocumentFields.driveFileId?.stringValue||"missing")+", requestedDriveFileId="+fileId+", callerRole="+(controlledAdmin?"administrator":String(controlledDocumentFields.ownerUid?.stringValue||"")===claims.user_id?"owner":"authorized_or_unrelated")+", recordExists="+Boolean(controlledDocument)+", fileIdMatches="+(storedDriveId===fileId)+")."},403,corsHeaders(request));
  }

  const accessToken = await getDriveAccessToken(env);
  const metadata = await driveFetch(env, accessToken, `/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,description,parents`);
  const description = parseDescription(metadata.description);
  if (!description?.irpaGovernance) {
    return json({ ok: false, error: "The requested file is not an IRPA governance document." }, 403, corsHeaders(request));
  }
  const purpose = String(description.purpose || "");
  if(purpose==="IRPA Personnel Archive"&&(!personnelAuthorized||!personnelFolderId||!personnelSubjectUid||String(description.ownerUid||"")!==personnelSubjectUid||!Array.isArray(metadata.parents)||!metadata.parents.includes(personnelFolderId)||!data.personnelProfileId)){
    return json({ok:false,error:"Administrative personnel archive download authorization failed."},403,corsHeaders(request));
  }

  if ((purpose === "Controlled Documents" || purpose === "Board of Directors Governance Documents") &&
      controlledDocument && String(controlledDocumentFields.driveFileId?.stringValue || controlledDocumentFields.fileId?.stringValue || "") === fileId &&
      String(description.documentId || "") !== cleanId(data.documentId || "")) {
    await repairSignatureAssetDescription(env, accessToken, fileId, description, cleanId(data.documentId), claims, "", "controlled-document/download");
  }
  if (purpose === "Communication Media" && !(await authorizeCommunicationMediaDownload(env, claims))) {
    return json({ ok:false, error:"Your registered IRPA role does not permit access to the communications media archive." },403,corsHeaders(request));
  }
  if (purpose === "Signed Documents Archive") {
    return json({ ok:false, error:"Signed workflow PDFs must be retrieved through the Signature Portal envelope-authorized route." },403,corsHeaders(request));
  }
  if (purpose === "Controlled Documents" || purpose === "Board of Directors Governance Documents") {
    if (!data.documentId || !controlledDocument || String(controlledDocumentFields.driveFileId?.stringValue || controlledDocumentFields.fileId?.stringValue || "") !== fileId) {
      return json({ok:false,error:"Controlled document authorization failed (failedCondition=firestore_document_file_match, documentId="+cleanId(data.documentId||"")+", documents.fileId="+String(controlledDocumentFields.fileId?.stringValue||"missing")+", documents.driveFileId="+String(controlledDocumentFields.driveFileId?.stringValue||"missing")+", requestedDriveFileId="+fileId+", Drive.description.documentId="+String(description.documentId||"missing")+", callerRole="+(controlledAdmin?"administrator":String(controlledDocumentFields.ownerUid?.stringValue||"")===claims.user_id?"owner":"authorized_or_unrelated")+")."},403,corsHeaders(request));
    }
  }
  if (description.purpose === "Signature Profile" && description.ownerUid !== claims.user_id) {
    return json({ ok: false, error: "This signature asset is restricted to its owner." }, 403, corsHeaders(request));
  }

  const size = Number(metadata.size || 0);
  if (size > (purpose === "Communication Media" ? 25 * 1024 * 1024 : MAX_BYTES)) return json({ ok: false, error: purpose === "Communication Media" ? "The requested media file exceeds the 25 MB limit." : "The requested file exceeds the 10 MB limit." }, 400, corsHeaders(request));

  const media = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!media.ok) throw new Error("Google Drive download failed.");

  const buffer = new Uint8Array(await media.arrayBuffer());
  return json({
    ok: true,
    fileId,
    fileName: metadata.name,
    contentType: metadata.mimeType,
    base64: uint8ToBase64(buffer)
  }, 200, corsHeaders(request));
}



async function repairSignatureAssetDescription(env, accessToken, fileId, description, documentId, claims, envelopeId, routeName) {
  if (String(description?.documentId || "") === String(documentId || "")) return false;
  const repaired = {...(description || {}), documentId:String(documentId)};
  await driveFetch(env, accessToken, "/drive/v3/files/" + encodeURIComponent(fileId), {
    method:"PATCH", body:JSON.stringify({description:JSON.stringify(repaired)})
  });
  const firebaseToken = await getFirestoreAdminAccessToken(env);
  const base = "projects/" + getFirebaseProjectId(env) + "/databases/(default)/documents";
  const auditId = "signature-asset-description-repair-" + Date.now() + "-" + crypto.randomUUID().slice(0,12);
  const auditFields = {
    action:{stringValue:"SIGNATURE_ASSET_DESCRIPTION_REPAIRED"},
    category:{stringValue:"SYSTEM_SECURITY"},
    description:{stringValue:"Drive description documentId repaired from authoritative Firestore document record after successful authorization."},
    actorUid:{stringValue:String(claims.user_id || "")}, recordId:{stringValue:String(documentId)},
    envelopeId:{stringValue:String(envelopeId || "")}, driveFileId:{stringValue:String(fileId)},
    previousDescriptionDocumentId:{stringValue:String(description?.documentId || "")},
    repairedDescriptionDocumentId:{stringValue:String(documentId)}, route:{stringValue:String(routeName)},
    createdAt:{timestampValue:new Date().toISOString()}
  };
  const response = await fetch("https://firestore.googleapis.com/v1/" + base + "/audit?documentId=" + encodeURIComponent(auditId), {
    method:"POST", headers:{"Authorization":"Bearer " + firebaseToken,"Content-Type":"application/json"},
    body:JSON.stringify({fields:auditFields})
  });
  if (!response.ok) throw new Error("Drive description was repaired but its audit entry could not be persisted (HTTP " + response.status + ").");
  return true;
}

async function downloadSignatureFile(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const data = await request.json();
  const fileId = String(data.fileId || "").trim();
  const documentId = cleanId(data.documentId || "");
  const envelopeId = cleanId(data.envelopeId || "");
  if (!fileId) return json({ok:false,error:"Google Drive file ID is required."},400,corsHeaders(request));
  if (!documentId || !envelopeId) return json({ok:false,error:"Signature asset retrieval requires documentId and envelopeId."},400,corsHeaders(request));

  const firestoreAdminToken = await getFirestoreAdminAccessToken(env);
  const envelope = await getFirestoreDocument(env, "signatureEnvelopes/" + envelopeId, firestoreAdminToken);
  const envelopeFields = envelope?.fields || {};
  const envelopeDocumentId = String(envelopeFields.documentId?.stringValue || "");
  const document = await getFirestoreDocument(env, "documents/" + documentId, firestoreAdminToken);
  const documentFields = document?.fields || {};
  const recordDriveId = String(documentFields.driveFileId?.stringValue || documentFields.fileId?.stringValue || "");
  const adminProfile = await getFirestoreDocument(env, "adminProfiles/" + claims.user_id, firestoreAdminToken);
  const isAdministrator = (Boolean(adminProfile?.fields?.active?.booleanValue)
    && String(adminProfile?.fields?.role?.stringValue || "") === "Administrator");
  const actor = String(claims.user_id || "");
  const owner = String(envelopeFields.ownerUid?.stringValue || "");
  const sender = String(envelopeFields.senderUid?.stringValue || "");
  const recipients = firestoreMapArray(envelopeFields.recipients);
  const participantUids = [...new Set([...firestoreStringArray(envelopeFields.participantUids),...firestoreStringArray(envelopeFields.actionUids),...recipients.map(r=>String(r?.uid||"")).filter(Boolean)])];
  const actorIndex = recipients.findIndex(r => String(r?.uid || "") === actor);
  const currentSignerUid = String(envelopeFields.currentSignerUid?.stringValue || "");
  const currentIndex = recipients.findIndex(r => String(r?.uid || "") === currentSignerUid);
  const actorRecipient = actorIndex >= 0 ? recipients[actorIndex] : null;
  const actorSigned = Boolean(actorRecipient && (String(actorRecipient.status || "").toLowerCase() === "signed" || actorRecipient.signedAt || actorRecipient.completedAt))
    || firestoreMapArray(envelopeFields.workflowHistory).some(h=>String(h?.uid||h?.signerUid||"")===actor&&(h?.signedAt||h?.completedAt||/signed|completed/i.test(String(h?.status||h?.action||""))));
  const signerVisible = actorIndex >= 0 && (actor === currentSignerUid || (currentIndex >= 0 && actorIndex < currentIndex && actorSigned));
  const role = isAdministrator ? "administrator" : actor === owner ? "owner" : actor === sender ? "sender" : participantUids.includes(actor) ? "participant" : "stranger";
  const envelopeExists = Boolean(envelope), envelopeDocumentMatches = Boolean(envelope && envelopeDocumentId === documentId);
  const documentRecordExists = Boolean(document), fileIdMatches = Boolean(document && recordDriveId === fileId);
  const relationshipAllowed = canReadFirestoreSignatureAsset({
    authenticatedUid:actor,isAdmin:isAdministrator,envelopeExists,envelopeDocumentId,
    requestedDocumentId:documentId,documentRecordExists,recordDriveFileId:recordDriveId,
    requestedDriveFileId:fileId,envelopeOwnerUid:owner,envelopeSenderUid:sender,
    recipients,currentSignerUid,workflowHistory:firestoreMapArray(envelopeFields.workflowHistory)
  });
  if (!envelopeExists || !envelopeDocumentMatches || !documentRecordExists || !fileIdMatches || !relationshipAllowed) {
    const driveToken = await getDriveAccessToken(env);
    const driveMetadata = await driveFetch(env,driveToken,"/drive/v3/files/"+encodeURIComponent(fileId)+"?fields=id,description").catch(()=>({}));
    const driveDescription = parseDescription(driveMetadata.description || "");
    const conditions = {envelopeExists,envelopeDocumentMatches,documentRecordExists,fileIdMatches,relationshipAllowed,signerVisible,actorSigned};
    const failed = Object.keys(conditions).filter(key=>!conditions[key]);
    return json({ok:false,error:"Signature asset authorization failed (failedCondition="+(failed.join(",")||"unknown")+", envelopeId="+envelopeId+", envelope.documentId="+(envelopeDocumentId||"missing")+", documentsRecordId="+(documentRecordExists?documentId:"missing")+", documents.fileId="+String(documentFields.fileId?.stringValue||"missing")+", documents.driveFileId="+String(documentFields.driveFileId?.stringValue||"missing")+", requestedDriveFileId="+fileId+", Drive.description.documentId="+String(driveDescription.documentId||"missing")+", callerRole="+role+")."},403,corsHeaders(request));
  }
  const accessToken = await getDriveAccessToken(env);
  const metadata = await driveFetch(env,accessToken,"/drive/v3/files/"+encodeURIComponent(fileId)+"?fields=id,name,mimeType,size,description");
  const description = parseDescription(metadata.description);
  if (!description?.irpaGovernance) return json({ok:false,error:"The requested file is not an IRPA governance document."},403,corsHeaders(request));
  if (String(description.documentId||"") !== documentId) await repairSignatureAssetDescription(env,accessToken,fileId,description,documentId,claims,envelopeId,"signature-file/download");
  const size = Number(metadata.size||0);
  if (size > MAX_BYTES) return json({ok:false,error:"The requested file exceeds the 10 MB limit."},400,corsHeaders(request));
  const media = await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(fileId)+"?alt=media",{headers:{Authorization:"Bearer "+accessToken}});
  if (!media.ok) throw new Error("Google Drive download failed.");
  const buffer = new Uint8Array(await media.arrayBuffer());
  return json({ok:true,fileId,fileName:metadata.name,contentType:metadata.mimeType,base64:uint8ToBase64(buffer)},200,corsHeaders(request));
}

async function finalizeSignatureProfileArchives(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const data = await request.json();
  const envelopeId = cleanId(data.envelopeId || "");
  const finalHash = String(data.finalHash || "").trim();
  const originalHash = String(data.originalHash || "").trim();
  const base64 = String(data.base64 || "");
  const fileSize = Number(data.fileSize || 0);
  if (!envelopeId || !finalHash || !base64 || !Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_BYTES) {
    return json({ok:false,error:"Completed signature archive data is incomplete."},400,corsHeaders(request));
  }

  const firestoreAdminToken = await getFirestoreAdminAccessToken(env);
  const envelope = await getFirestoreDocument(env, `signatureEnvelopes/${envelopeId}`, firestoreAdminToken);
  const fields = envelope?.fields || {};
  const status = fields.status?.stringValue || "";
  const lastSignedByUid = fields.lastSignedByUid?.stringValue || "";
  if (status !== "Completed" || lastSignedByUid !== claims.user_id) {
    return json({ok:false,error:"Final signer authorization is required before distributing the completed document to signer archives."},403,corsHeaders(request));
  }

  const recipients = firestoreMapArray(fields.recipients);
  const actionRecipients = recipients.filter(r => !r.accessOnly && r.uid);
  if (!actionRecipients.length) {
    return json({ok:true,envelopeId,deliveries:{}},200,corsHeaders(request));
  }

  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  if (bytes.length !== fileSize) return json({ok:false,error:"Completed signed PDF size could not be verified."},400,corsHeaders(request));

  const accessToken = await getDriveAccessToken(env);
  const rootId = await findOrCreateFolder(env, accessToken, getDriveRootFolderName(env));
  const signaturesId = await findOrCreateFolder(env, accessToken, "Signature Profiles", rootId);
  const deliveries = {};

  for (const recipient of actionRecipients) {
    const uid = cleanId(recipient.uid);
    const email = String(recipient.email || "").trim().toLowerCase();
    if (!uid) continue;
    const folderName = `IRPA-SIGNATURE-${uid}`;
    const folderId = await findOrCreateFolder(env, accessToken, folderName, signaturesId, {
      irpaGovernanceSignatureFolder: true,
      ownerUid: uid,
      folderUid: uid,
      purpose: "Member Signature Profile"
    });
    if (email) await ensureSignatureFolderPermission(env, accessToken, folderId, email);
    const completedFolderId = await findOrCreateFolder(env, accessToken, "Completed Signed Documents", folderId, {
      irpaGovernanceSignatureProfileArchive: true,
      ownerUid: uid,
      folderUid: uid,
      purpose: "Completed Documents Signed by Profile Owner"
    });
    const fileName = `completed-${envelopeId}-${finalHash}.pdf`;
    const metadata = {
      name: fileName,
      parents: [completedFolderId],
      mimeType: "application/pdf",
      description: JSON.stringify({
        irpaGovernance: true,
        uploadedByUid: claims.user_id,
        purpose: "Signature Profile",
        ownerUid: uid,
        envelopeId,
        signerUid: uid,
        finalSignerUid: claims.user_id,
        originalHash,
        finalHash,
        archiveProtocol: "IRPA-SIGNER-COPY-V2",
        archiveState: "Final Completed Document"
      })
    };
    const boundary = `irpa-${crypto.randomUUID()}`;
    const body = buildMultipartBody(boundary, metadata, bytes, "application/pdf");
    const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,createdTime,parents", {
      method:"POST",
      headers:{Authorization:`Bearer ${accessToken}`,"Content-Type":`multipart/related; boundary=${boundary}`},
      body
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message || `Unable to archive completed document for signer ${uid}.`);
    deliveries[uid] = {
      fileId: result.id,
      fileName: result.name,
      webViewLink: result.webViewLink || `https://drive.google.com/file/d/${result.id}/view`,
      folderId: completedFolderId,
      folderLink: `https://drive.google.com/drive/folders/${encodeURIComponent(completedFolderId)}`,
      myDocumentsPortal: "My Documents",
      myDocumentsPortalPath: `My Documents/Completed Signed Documents/${fileName}`,
      finalHash,
      archiveProtocol: "IRPA-SIGNER-COPY-V2"
    };
  }

  return json({ok:true,envelopeId,deliveries},200,corsHeaders(request));
}

async function ensureSignatureProfileFolder(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const { memberRecord, employeeRecord } = await getInstitutionalProfileForUser(env, claims);
  const adminRecord = await getFirestoreDocument(env, `adminProfiles/${claims.user_id}`, await getFirestoreAdminAccessToken(env));
  const isSignatureProfileOwner = Boolean(memberRecord) || Boolean(employeeRecord);
  const isAdmin = Boolean(adminRecord?.fields?.active?.booleanValue);
  if (!isSignatureProfileOwner && !isAdmin) {
    return json({ ok: false, error: "A registered IRPA member or employee profile is required before a Signature Profile archive can be created." }, 403, corsHeaders(request));
  }

  const data = await request.json();
  const requestedUid = cleanId(data.uid || claims.user_id);
  const requestedEmail = String(data.email || claims.email || "").trim().toLowerCase();
  if (!requestedUid) return json({ ok: false, error: "Member UID is required." }, 400, corsHeaders(request));
  if (requestedUid === claims.user_id && requestedEmail && requestedEmail !== String(claims.email || "").trim().toLowerCase()) {
    return json({ ok: false, error: "The signature-folder email does not match the authenticated account." }, 403, corsHeaders(request));
  }

  if (!canProvisionSignatureProfileFolder({ authenticatedUid: claims.user_id, requestedUid, isAdmin })) {
    return json({ ok: false, error: "You may only provision your own signature folder." }, 403, corsHeaders(request));
  }

  const accessToken = await getDriveAccessToken(env);
  const rootId = await findOrCreateFolder(env, accessToken, getDriveRootFolderName(env));
  const signaturesId = await findOrCreateFolder(env, accessToken, "Signature Profiles", rootId);
  const folderName = `IRPA-SIGNATURE-${requestedUid}`;
  const folderId = await findOrCreateFolder(env, accessToken, folderName, signaturesId, {
    irpaGovernanceSignatureFolder: true,
    ownerUid: requestedUid,
    folderUid: requestedUid,
    purpose: "Member Signature Profile"
  });

  // Prescribed personal archive for every completed signing action by this profile.
  // It is a child of the established Signature Profile and is never a loose folder.
  const completedDocumentsFolderId = await findOrCreateFolder(
    env,
    accessToken,
    "Completed Signed Documents",
    folderId,
    {
      irpaGovernanceSignatureProfileArchive: true,
      ownerUid: requestedUid,
      folderUid: requestedUid,
      purpose: "Completed Documents Signed by Profile Owner"
    }
  );

  let folderShared = false;
  if (requestedEmail) {
    folderShared = await ensureSignatureFolderPermission(env, accessToken, folderId, requestedEmail);
  }

  return json({
    ok: true,
    uid: requestedUid,
    folderId,
    folderName,
    parentFolderId: signaturesId,
    completedDocumentsFolderId,
    completedDocumentsFolderName: "Completed Signed Documents",
    completedDocumentsFolderPath: `IRPA Governance System/Signature Profiles/${folderName}/Completed Signed Documents`,
    completedDocumentsFolderLink: `https://drive.google.com/drive/folders/${completedDocumentsFolderId}`,
    folderShared,
    path: `IRPA Governance System/Signature Profiles/${folderName}`
  }, 200, corsHeaders(request));
}


const MEETING_ARCHIVE_POLICIES = Object.freeze({
  GOVERNANCE: { label: "Governance Meetings", classification: "Restricted" },
  ADMINISTRATIVE: { label: "Administrative Meetings", classification: "Restricted" },
  STAFF: { label: "Staff Meetings", classification: "Internal" },
  GENERAL: { label: "General Meetings", classification: "Internal" },
  OTHER: { label: "Other Meetings", classification: "Restricted" }
});

async function meetingArchiveContext(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const data = await request.json();
  const category = String(data.meetingCategory || "").trim().toUpperCase();
  const policy = MEETING_ARCHIVE_POLICIES[category];
  if (!policy) return { response: json({ok:false,error:"A valid meeting category is required."},400,corsHeaders(request)) };
  const accessToken = await getDriveAccessToken(env);
  const rootId = await findOrCreateFolder(env, accessToken, getDriveRootFolderName(env));
  const archiveRootId = await findOrCreateFolder(env, accessToken, "Meeting Archives", rootId, {
    irpaGovernanceArchive:true, purpose:"IRPA Meeting Product Archives"
  });
  return {claims,data,category,policy,accessToken,rootId,archiveRootId};
}


function firestoreFieldValue(field) {
  if (!field) return null;
  if (field.stringValue !== undefined) return field.stringValue;
  if (field.booleanValue !== undefined) return field.booleanValue;
  if (field.integerValue !== undefined) return Number(field.integerValue);
  if (field.doubleValue !== undefined) return Number(field.doubleValue);
  if (field.arrayValue?.values) return field.arrayValue.values.map(firestoreFieldValue);
  if (field.mapValue?.fields) return Object.fromEntries(Object.entries(field.mapValue.fields).map(([k,v])=>[k,firestoreFieldValue(v)]));
  return null;
}
async function queryMeetingArchiveRecords(env, collectionName, meetingId, token) {
  const response=await fetch("https://firestore.googleapis.com/v1/projects/"+getFirebaseProjectId(env)+"/databases/(default)/documents:runQuery",{
    method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify({structuredQuery:{from:[{collectionId:collectionName}],where:{fieldFilter:{field:{fieldPath:"meetingId"},op:"EQUAL",value:{stringValue:meetingId}}},limit:200}})
  });
  if(!response.ok)throw new Error("Unable to verify meeting archive access.");
  const rows=await response.json();
  return rows.filter(row=>row.document).map(row=>({id:row.document.name.split("/").pop(),...(Object.fromEntries(Object.entries(row.document.fields||{}).map(([k,v])=>[k,firestoreFieldValue(v)])))}));
}
async function authorizeMeetingArchiveUser(env, claims, meetingId, meetingCategory) {
  if(!meetingId)throw new Error("Meeting ID is required to access a category archive.");
  const privilegedToken=await getFirestoreAdminAccessToken(env);
  const doc=await getFirestoreDocument(env,"meetings/"+meetingId,privilegedToken);
  if(!doc)throw new Error("The authoritative meeting record was not found.");
  const meeting=Object.fromEntries(Object.entries(doc.fields||{}).map(([k,v])=>[k,firestoreFieldValue(v)]));
  const category=String(meeting.meetingCategory||meeting.meetingPolicyId||meeting.category||"OTHER").trim().toUpperCase();
  if(category!==meetingCategory)throw new Error("Meeting category does not match the requested Google Drive archive.");
  const uid=String(claims.user_id||"");
  const email=String(claims.email||"").trim().toLowerCase();
  const adminEmail=String(env.AUTHORIZED_DRIVE_EMAIL||"").trim().toLowerCase();
  if(claims.admin===true||(adminEmail&&email===adminEmail))return {meeting,category,uid,email,privilegedToken};
  const directKeys=["initiatorUid","createdByUid","chairpersonUid","secretaryUid"];
  if(directKeys.some(key=>String(meeting[key]||"")===uid))return {meeting,category,uid,email,privilegedToken};
  const listedKeys=["participantUids","attendeeUids","memberUids","invitedUids","subscriberUids"];
  if(listedKeys.some(key=>Array.isArray(meeting[key])&&meeting[key].map(String).includes(uid)))return {meeting,category,uid,email,privilegedToken};
  const people=[...(Array.isArray(meeting.participants)?meeting.participants:[]),...(Array.isArray(meeting.attendees)?meeting.attendees:[])];
  if(people.some(p=>String(p?.uid||p?.userId||p?.memberUid||"")===uid||(email&&String(p?.email||p?.participantEmail||"").trim().toLowerCase()===email)))return {meeting,category,uid,email,privilegedToken};
  const subscriptions=await queryMeetingArchiveRecords(env,"meetingSubscriptions",meetingId,privilegedToken);
  if(subscriptions.some(row=>([row.uid,row.subscriberUid,row.userId,row.memberUid,row.participantUid].map(v=>String(v||"")).includes(uid)||(email&&[row.email,row.subscriberEmail,row.participantEmail].some(v=>String(v||"").trim().toLowerCase()===email)))&&!["revoked","cancelled","canceled","inactive","removed"].includes(String(row.status||"").toLowerCase())))return {meeting,category,uid,email,privilegedToken};
  const participants=await queryMeetingArchiveRecords(env,"participants",meetingId,privilegedToken);
  if(participants.some(row=>(String(row.participantUid||row.uid||row.userId||"")===uid||(email&&String(row.participantEmail||row.email||"").trim().toLowerCase()===email))&&!["revoked","cancelled","canceled","inactive","removed"].includes(String(row.status||"").toLowerCase())))return {meeting,category,uid,email,privilegedToken};
  throw new Error("This account is not a registered participant or subscriber for the selected meeting.");
}

async function provisionMeetingCategoryArchive(request, env) {
  const ctx = await meetingArchiveContext(request, env);
  if (ctx.response) return ctx.response;
  const {claims,category,policy,accessToken,archiveRootId}=ctx;
  const authorisedEmail=String(env.AUTHORIZED_DRIVE_EMAIL||"").trim().toLowerCase();
  if (!(claims.admin===true || (authorisedEmail && String(claims.email||"").trim().toLowerCase()===authorisedEmail))) {
    return json({ok:false,error:"Only the authorised IRPA administrator may provision category archive folders."},403,corsHeaders(request));
  }
  const folderName="IRPA "+policy.label+" Archive";
  const folderId=await findOrCreateFolder(env,accessToken,folderName,archiveRootId,{
    irpaGovernanceArchive:true, purpose:"IRPA Meeting Category Archive",
    meetingCategory:category, classification:policy.classification,
    archiveAccess:"Restricted", createdByUid:claims.user_id
  });
  return json({
    ok:true,provider:"Google Drive",meetingCategory:category,
    archiveName:folderName,folderId,
    archivePath:"IRPA Governance System/Meeting Archives/"+folderName,
    archiveUidLink:"https://drive.google.com/drive/folders/"+encodeURIComponent(folderId),
    classification:policy.classification,archiveAccess:"Restricted"
  },200,corsHeaders(request));
}

async function getMeetingCategoryArchive(request, env) {
  const ctx = await meetingArchiveContext(request, env);
  if (ctx.response) return ctx.response;
  const {claims,data,category,policy,accessToken,archiveRootId}=ctx;
  try{await authorizeMeetingArchiveUser(env,claims,String(data.meetingId||""),category)}catch(error){return json({ok:false,error:error.message||"Meeting archive access denied."},403,corsHeaders(request))}
  const folderName="IRPA "+policy.label+" Archive";
  const query=["name='"+folderName.replace(/'/g,"\\'")+"'","mimeType='application/vnd.google-apps.folder'","trashed=false","'"+archiveRootId+"' in parents"].join(" and ");
  const listed=await driveFetch(env,accessToken,"/drive/v3/files?q="+encodeURIComponent(query)+"&spaces=drive&pageSize=10&fields=files(id,name,description,parents)");
  const folder=listed.files?.[0];
  if(!folder?.id)return json({ok:false,error:"The Google Drive archive for "+policy.label+" has not been provisioned. Ask the IRPA administrator to create all five category archives first."},404,corsHeaders(request));
  let metadata={};
  try{metadata=JSON.parse(folder.description||"{}")}catch{}
  if(metadata.irpaGovernanceArchive!==true||metadata.meetingCategory!==category)return json({ok:false,error:"The Google Drive folder does not match the registered meeting archive policy."},403,corsHeaders(request));
  return json({
    ok:true,provider:"Google Drive",meetingCategory:category,
    archiveName:folderName,folderId:folder.id,
    archivePath:"IRPA Governance System/Meeting Archives/"+folderName,
    archiveUidLink:"https://drive.google.com/drive/folders/"+encodeURIComponent(folder.id),
    classification:policy.classification,archiveAccess:"Restricted"
  },200,corsHeaders(request));
}

async function ensureDocumentArchiveFolder(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const data = await request.json();
  const documentId = cleanId(data.documentId || "");
  if (!documentId) return json({ok:false,error:"Document UID is required."},400,corsHeaders(request));

  const classification = String(data.classification || "Public").trim();
  const archiveCategory = String(data.archiveCategory || "Administrative Documents").trim();
  const allowedCategories = ["Finance Documents","Procurement Documents","Governance Documents","Administrative Documents","Research Documents","Policies and Strategic Plans"];
  if (isResearchArchiveRequest(data.documentType, archiveCategory)) {
    const {memberRecord,employeeRecord} = await getInstitutionalProfileForUser(env,claims);
    const adminRecord = await getFirestoreDocument(env,"adminProfiles/"+claims.user_id,await getFirestoreAdminAccessToken(env));
    if (!isActiveResearchArchiveAuthority(memberRecord,employeeRecord,adminRecord)) return json({ok:false,error:"Research Archive upload authority is required."},403,corsHeaders(request));
    if (classification === "Public") return json({ok:false,error:"Research Archive documents cannot be classified as Public."},403,corsHeaders(request));
  }
  const allowedClassifications = ["Public","Internal","Confidential","Restricted"];
  if (!allowedCategories.includes(archiveCategory)) return json({ok:false,error:"Invalid document archive category."},400,corsHeaders(request));
  if (!allowedClassifications.includes(classification)) return json({ok:false,error:"Invalid document access classification."},400,corsHeaders(request));

  const title = cleanName(data.title || documentId);
  const reference = cleanName(data.reference || documentId);
  const isPublic = classification === "Public";
  const accessToken = await getDriveAccessToken(env);

  const rootId = await findOrCreateFolder(env, accessToken, getDriveRootFolderName(env));
  const archiveRootId = await findOrCreateFolder(env, accessToken, "Document Archives", rootId, {
    irpaGovernanceArchive:true,
    purpose:"Controlled Document Archives"
  });
  const categoryId = await findOrCreateFolder(env, accessToken, archiveCategory, archiveRootId, {
    irpaGovernanceArchive:true,
    archiveCategory,
    purpose:"Controlled Document Category"
  });
  const classificationId = await findOrCreateFolder(env, accessToken, classification, categoryId, {
    irpaGovernanceArchive:true,
    archiveCategory,
    classification,
    purpose:"Controlled Document Classification"
  });
  const folderName = `IRPA-DOC-${documentId}`;
  const folderId = await findOrCreateFolder(env, accessToken, folderName, classificationId, {
    irpaGovernanceArchive:true,
    purpose:"Controlled Document",
    documentId,
    documentUid:documentId,
    documentTitle:title,
    documentReference:reference,
    archiveCategory,
    classification,
    publicAccess:isPublic
  });

  if (isPublic) await ensureAnyoneReaderPermission(env, accessToken, folderId);

  return json({
    ok:true,
    documentUid:documentId,
    folderId,
    folderName,
    archiveRootId,
    categoryId,
    classificationId,
    archiveCategory,
    classification,
    archivePath:`IRPA Governance System/Document Archives/${archiveCategory}/${classification}/${folderName}`,
    archiveUidLink:`https://drive.google.com/drive/folders/${folderId}`,
    archiveCategoryUidLink:`https://drive.google.com/drive/folders/${categoryId}`,
    archiveAccess:isPublic?"Public":"Restricted",
    createdByUid:claims.user_id
  },200,corsHeaders(request));
}

async function provisionDocumentArchive(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const data = await request.json();
  const documentId = cleanId(data.documentId || "");
  if (!documentId) return json({ok:false,error:"Document ID is required."},400,corsHeaders(request));
  const document = await getFirestoreDocument(env, `documents/${documentId}`, await getFirestoreAdminAccessToken(env));
  if (!document) return json({ok:false,error:"Document registry record was not found."},404,corsHeaders(request));
  const archive = await ensureDocumentArchiveFolder(new Request(request.url,{method:"POST",headers:request.headers,body:JSON.stringify(data)}),env);
  const fileId = document.fields?.fileId?.stringValue || "";
  let archivedFileId = "";
  let archivedFileLink = "";
  if (fileId) {
    const accessToken = await getDriveAccessToken(env);
    const copied = await driveFetch(env,accessToken,`/drive/v3/files/${encodeURIComponent(fileId)}/copy?supportsAllDrives=true`,{
      method:"POST",
      body:JSON.stringify({name:cleanName(document.fields?.fileName?.stringValue||document.fields?.title?.stringValue||"Controlled Document.pdf"),parents:[archive.folderId]})
    });
    archivedFileId=copied.id||"";
    archivedFileLink=archivedFileId?`https://drive.google.com/file/d/${archivedFileId}/view`:"";
    if(archive.archiveAccess==="Public"&&archivedFileId) await ensureAnyoneReaderPermission(env,accessToken,archivedFileId);
  }
  return json({...archive,archivedFileId,archivedFileLink},200,corsHeaders(request));
}

async function ensureAnyoneReaderPermission(env, accessToken, folderId) {
  const existing = await driveFetch(
    env,
    accessToken,
    `/drive/v3/files/${encodeURIComponent(folderId)}/permissions?fields=permissions(id,type,role)&pageSize=100`
  );
  if ((existing.permissions || []).some(p => p.type === "anyone" && ["reader","commenter","writer"].includes(p.role))) {
    return true;
  }
  await driveFetch(env, accessToken, `/drive/v3/files/${encodeURIComponent(folderId)}/permissions?sendNotificationEmail=false`, {
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({type:"anyone",role:"reader"})
  });
  return true;
}

async function ensureSignedDocumentArchive(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const selectedSessionId=String(request.headers.get("x-irpa-access-session")||"").trim();
  let officeContext=null;
  if(selectedSessionId){
    const adminToken=await getFirestoreAdminAccessToken(env);
    if(!officeDocumentAttributionEnabled(env))return json({ok:false,code:"OFFICE_OWNERSHIP_DISABLED",error:"Office-owned signed-document archive is not enabled; no personal-profile fallback was used."},409,corsHeaders(request));
    officeContext=await resolveSignatureOfficeContext(request,env,claims,adminToken);
  }
  const data = await request.json();
  const documentId = cleanId(data.documentId || "");
  if (!documentId) return json({ok:false,error:"Document UID is required."},400,corsHeaders(request));
  const document = await getFirestoreDocument(env, `documents/${documentId}`, await getFirestoreAdminAccessToken(env));
  if (!document) return json({ok:false,error:"Document registry record was not found."},404,corsHeaders(request));
  const fields = document.fields || {};
  const classification = String(data.classification || fields.classification?.stringValue || "Public").trim();
  const archiveCategory = String(data.archiveCategory || fields.archiveCategory?.stringValue || "Administrative Documents").trim();
  const title = cleanName(data.title || fields.title?.stringValue || documentId);
  const reference = cleanName(data.reference || fields.reference?.stringValue || documentId);
  const documentType = String(fields.documentType?.stringValue || data.documentType || "Administrative Document").trim();
  const governanceArchive = /governance/i.test(documentType);
  const allowedCategories = ["Finance Documents","Procurement Documents","Governance Documents","Administrative Documents","Research Documents","Policies and Strategic Plans"];
  if (isResearchArchiveRequest(documentType, archiveCategory)) {
    const {memberRecord,employeeRecord} = await getInstitutionalProfileForUser(env,claims);
    const adminRecord = await getFirestoreDocument(env,"adminProfiles/"+claims.user_id,await getFirestoreAdminAccessToken(env));
    if (!isActiveResearchArchiveAuthority(memberRecord,employeeRecord,adminRecord)) return json({ok:false,error:"Research Archive upload authority is required."},403,corsHeaders(request));
    if (classification === "Public") return json({ok:false,error:"Research Archive documents cannot be classified as Public."},403,corsHeaders(request));
  }
  const allowedClassifications = ["Public","Internal","Confidential","Restricted"];
  if (!allowedCategories.includes(archiveCategory)) return json({ok:false,error:"Invalid document archive category."},400,corsHeaders(request));
  if (!allowedClassifications.includes(classification)) return json({ok:false,error:"Invalid document access classification."},400,corsHeaders(request));

  const accessToken = await getDriveAccessToken(env);
  const rootId = officeContext ? officeContext.ownerProfileFolderId : await findOrCreateFolder(env, accessToken, getDriveRootFolderName(env));
  const signedRootId = await findOrCreateFolder(env, accessToken, "Signed Documents Archive", rootId, {
    irpaGovernanceArchive:true,
    purpose:"Signed Documents Archive"
  });
  const categoryId = await findOrCreateFolder(env, accessToken, archiveCategory, signedRootId, {
    irpaGovernanceArchive:true,
    archiveCategory,
    purpose:"Signed Document Category"
  });
  const classificationId = await findOrCreateFolder(env, accessToken, classification, categoryId, {
    irpaGovernanceArchive:true,
    archiveCategory,
    classification,
    purpose:"Signed Document Classification"
  });
  const folderName = `IRPA-DOC-${documentId}`;
  const folderId = await findOrCreateFolder(env, accessToken, folderName, classificationId, {
    irpaGovernanceArchive:true,
    purpose:"Signed Document",
    documentId,
    documentUid:documentId,
    documentTitle:title,
    documentReference:reference,
    archiveCategory,
    classification,
    publicAccess:classification==="Public" && !officeContext
  });
  if (classification==="Public" && !officeContext) await ensureAnyoneReaderPermission(env,accessToken,folderId);

  let governanceRootId=null;
  let governanceClassificationId=null;
  let governanceFolderId=null;
  if (governanceArchive) {
    governanceRootId = await findOrCreateFolder(env, accessToken, "Board of Directors Governance Archive", rootId, {
      irpaGovernanceArchive:true,
      irpaBoardGovernanceArchive:true,
      purpose:"Board of Directors Governance Documents"
    });
    governanceClassificationId = await findOrCreateFolder(env, accessToken, classification, governanceRootId, {
      irpaGovernanceArchive:true,
      irpaBoardGovernanceArchive:true,
      classification,
      purpose:"Board of Directors Governance Signed Documents"
    });
    governanceFolderId = await findOrCreateFolder(env, accessToken, folderName, governanceClassificationId, {
      irpaGovernanceArchive:true,
      irpaBoardGovernanceArchive:true,
      purpose:"Board of Directors Governance Signed Document",
      documentId,
      documentUid:documentId,
      documentTitle:title,
      documentReference:reference,
      archiveCategory,
      classification
    });
    if (classification==="Public" && !officeContext) await ensureAnyoneReaderPermission(env,accessToken,governanceFolderId);
  }

  return json({
    ok:true,
    documentUid:documentId,
    folderId,
    archiveRootId:signedRootId,
    categoryId,
    classificationId,
    archiveCategory,
    classification,
    archivePath:`${officeContext?"Office Profile":"IRPA Governance System"}/Signed Documents Archive/${archiveCategory}/${classification}/${folderName}`,
    archiveUidLink:`https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`,
    archiveCategoryUidLink:`https://drive.google.com/drive/folders/${encodeURIComponent(categoryId)}`,
    archiveAccess:officeContext?"Restricted":classification==="Public"?"Public":"Restricted",
    ...(officeContext?{ownerProfileId:officeContext.officeProfileId,profileId:officeContext.officeProfileId,ownerProfileFolderId:officeContext.ownerProfileFolderId,ownerAuthorityRole:officeContext.verification.authorityRole,ownerAuthorityCapacity:officeContext.verification.authorityCapacity||"holder",ownerAuthorityDelegationId:officeContext.verification.authorityDelegationId||null}: {}),
    governanceArchive:governanceFolderId ? {
      rootId:governanceRootId,
      classificationId:governanceClassificationId,
      folderId:governanceFolderId,
      archivePath:`${officeContext?"Office Profile":"IRPA Governance System"}/Board of Directors Governance Archive/${classification}/Signed Documents/${folderName}`,
      archiveUidLink:`https://drive.google.com/drive/folders/${encodeURIComponent(governanceFolderId)}`
    } : null
  },200,corsHeaders(request));
}

async function ensureSignatureWorkflowFolder(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const data = await request.json();
  const envelopeId = cleanId(data.envelopeId || "");
  if (!envelopeId) return json({ok:false,error:"Signature workflow ID is required."},400,corsHeaders(request));
  const accessToken = await getDriveAccessToken(env);
  const rootId = await findOrCreateFolder(env, accessToken, getDriveRootFolderName(env));
  const workflowsId = await findOrCreateFolder(env, accessToken, "Signature Workflows", rootId, {
    irpaGovernanceSignatureWorkflow:true,
    purpose:"Signature Workflow Working Files"
  });
  const folderName = `IRPA-WORKFLOW-${envelopeId}`;
  const folderId = await findOrCreateFolder(env, accessToken, folderName, workflowsId, {
    irpaGovernanceSignatureWorkflow:true,
    envelopeId,
    ownerUid:claims.user_id,
    purpose:"Signature Workflow Working File"
  });
  return json({ok:true,envelopeId,folderId,folderName,archiveAccess:"Restricted",path:`IRPA Governance System/Signature Workflows/${folderName}`},200,corsHeaders(request));
}

async function getSessionProfile(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const [adminDoc, memberDoc, employeeDoc] = await Promise.all([
    getFirestoreDocument(env, `adminProfiles/${claims.user_id}`, claims.token),
    getFirestoreDocument(env, `members/${claims.user_id}`, claims.token),
    getFirestoreDocument(env, `employees/${claims.user_id}`, claims.token)
  ]);
  const admin = firestoreDocumentToPlain(adminDoc);
  const member = firestoreDocumentToPlain(memberDoc);
  const employee = firestoreDocumentToPlain(employeeDoc);
  return json({
    ok:true,
    uid:claims.user_id,
    email:claims.email || member?.email || employee?.email || "",
    admin: admin && admin.active === true ? admin : null,
    member: member && member.status === "Active" ? member : null,
    employee: employee || null
  },200,corsHeaders(request));
}

async function lookupInductionRegistration(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const data = await request.json();
  const enteredName = String(data.fullName || "").trim();
  if (enteredName.length < 2) return json({ok:true,matched:false,reason:"Enter at least 2 characters."},200,corsHeaders(request));

  const normalize = value => String(value || "").trim().toLowerCase().replace(/\s+/g," ");
  const target = normalize(enteredName);
  const member = await getFirestoreDocument(env, `members/${cleanId(claims.user_id)}`, claims.token);
  const employee = await getFirestoreDocument(env, `employees/${cleanId(claims.user_id)}`, claims.token);
  const invitationRows = await queryFirestoreByEmail(env, "invitations", "email", claims.email || "", claims.token);

  const memberFields = member?.fields || {};
  const employeeFields = employee?.fields || {};
  const invitationRecords = invitationRows.map(row => row.document).filter(Boolean);
  const invitation = invitationRecords
    .map(doc => firestoreDocumentToPlain(doc))
    .filter(x => normalize(x.email) === normalize(claims.email) && normalize(x.name) === target)
    .sort((a,b) => Number(b.updatedAt?.timestampValue ? Date.parse(b.updatedAt.timestampValue) : 0) - Number(a.updatedAt?.timestampValue ? Date.parse(a.updatedAt.timestampValue) : 0))[0] || null;

  const memberPlain = firestoreDocumentToPlain(member);
  const employeePlain = firestoreDocumentToPlain(employee);
  const ownNames = [employeePlain?.name, memberPlain?.name].filter(Boolean).map(normalize);
  const nameMatchesOwnRecord = ownNames.includes(target);
  if (!nameMatchesOwnRecord && !invitation) {
    return json({ok:true,matched:false,reason:"No registration record matching the entered full name was found for the authenticated IRPA account."},200,corsHeaders(request));
  }

  const number = employeeFields.employeeNumber?.stringValue || memberFields.memberNumber?.stringValue || "";
  const merged = {
    fullName: employeePlain?.name || memberPlain?.name || invitation?.name || enteredName,
    email: claims.email || employeePlain?.email || memberPlain?.email || invitation?.email || "",
    registrationNumber: number,
    employeeNumber: employeeFields.employeeNumber?.stringValue || "",
    memberNumber: memberFields.memberNumber?.stringValue || "",
    role: employeePlain?.role || memberPlain?.role || invitation?.role || "",
    department: employeePlain?.department || memberPlain?.department || invitation?.department || "",
    unit: employeePlain?.unit || memberPlain?.unit || invitation?.unit || "",
    memberType: memberPlain?.memberType || invitation?.memberType || "",
    employmentType: employeePlain?.employmentType || invitation?.employmentType || "",
    employmentStatus: employeePlain?.status || employeePlain?.employmentStatus || "",
    memberStatus: memberPlain?.status || "",
    invitationStatus: invitation?.status || "",
    invitationId: invitation?.id || "",
    sources: [
      memberPlain ? "Members Registration" : null,
      employeePlain ? "Employees & Personnel Registration" : null,
      invitation ? "Member & Personnel Invitations" : null
    ].filter(Boolean)
  };
  return json({ok:true,matched:true,registration:merged},200,corsHeaders(request));
}

async function sendRegistrationNumber(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const data = await request.json();
  const uid = cleanId(data.uid || claims.user_id);
  if (uid !== claims.user_id) return json({ok:false,error:"Registration-number email may only be requested for the authenticated account."},403,corsHeaders(request));
  const member = await getFirestoreDocument(env, `members/${uid}`, claims.token);
  const employee = await getFirestoreDocument(env, `employees/${uid}`, claims.token);
  const memberFields = member?.fields || {};
  const employeeFields = employee?.fields || {};
  const number = employeeFields.employeeNumber?.stringValue || memberFields.memberNumber?.stringValue || "";
  const email = String(claims.email || employeeFields.email?.stringValue || memberFields.email?.stringValue || "").trim().toLowerCase();
  const name = employeeFields.name?.stringValue || memberFields.name?.stringValue || "IRPA Member/Employee";
  if (!number) return json({ok:false,error:"No IRPA member/employee registration number is currently assigned to this account."},409,corsHeaders(request));
  if (!email) return json({ok:false,error:"No official email address is available for this account."},409,corsHeaders(request));
  const subject = "IRPA Digital Board Governance — Registration Number Confirmation";
  const text = `Dear ${name},

Your IRPA Digital Board Governance induction form has been saved successfully.

Your existing IRPA registration number is: ${number}

This number was retrieved from the IRPA registration system and was not entered or changed during induction. Keep it for your IRPA Digital Governance System records.

Your completed induction has been routed to the registered department/unit for role and duties assignment.

Regards,
IRPA Administration
info@irpa.or.tz`;
  const htmlBody = `<!doctype html><html><body style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937"><h2>IRPA Digital Board Governance</h2><p>Dear ${escapeHtml(name)},</p><p>Your IRPA Digital Board Governance induction form has been saved successfully.</p><p><strong>Your IRPA registration number: ${escapeHtml(number)}</strong></p><p>This number was retrieved from the IRPA registration system and was not entered or changed during induction.</p><p>Your completed induction has been routed to the registered department/unit for role and duties assignment.</p><p>Regards,<br>IRPA Administration<br><a href="mailto:info@irpa.or.tz">info@irpa.or.tz</a></p></body></html>`;
  const messageId = await smtpSend(env,{to:email,subject,text,html:htmlBody});
  return json({ok:true,email,registrationNumber:number,emailRequested:true,provider:"IRPA Mail Server",deliveryStatus:"Submitted to mail.irpa.or.tz",messageId},200,corsHeaders(request));
}

async function sendGatewayInvitationEmail(request, env) {
  return handleSendInvitationEmail(request, env, {
    authenticateFirebaseRequest,
    enforceRateLimit: (runtimeEnv, recipient) => enforceServiceMailRateLimit(runtimeEnv, recipient),
    smtpSend: (runtimeEnv, message) => smtpSend(runtimeEnv, message),
    logger: console,
    json,
    corsHeaders
  });
}

async function notifyInvitationAdministrator(request, env, reason) {
  try {
    const body = await request.clone().json().catch(()=>({}));
    const token = String(body?.token||"").trim();
    const invitationId = token.split(".")[0] || "unknown";
    await smtpSend(env,{
      to: getAuthorizedDriveEmail(env),
      subject: "IRPA invitation requires a new link",
      text: `Invitation ${invitationId} could not be completed: ${String(reason||"expired or cancelled")}. The invitee has been instructed to request a new link.`,
      html: `<p>Invitation <strong>${invitationId}</strong> could not be completed: ${String(reason||"expired or cancelled")}. The invitee has been instructed to request a new link.</p>`
    });
  } catch (notificationError) {
    console.error("Invitation administrator notification failed", {message:String(notificationError?.message||notificationError)});
  }
}

async function withInvitationRetry(operation, stage) {
  let lastError;
  for (let attempt=1; attempt<=2; attempt+=1) {
    try { return await operation(); }
    catch (error) {
      if (error instanceof InvitationRedemptionError) throw error;
      lastError=error;
      console.error("Invitation operation failure", {stage,attempt,message:String(error?.message||error)});
      if (attempt===2) break;
      await new Promise(resolve=>setTimeout(resolve,150));
    }
  }
  throw lastError || new Error("Invitation operation failed.");
}

async function sendMemberInvitation(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const admin = await getFirestoreDocument(env, `adminProfiles/${claims.user_id}`, claims.token);
  await enforceMailRateLimit(env, claims.user_id);
  const data = await request.json();
  if (Object.prototype.hasOwnProperty.call(data, "meetingAccess")) return json({ok:false,error:"Meeting invitations must use the dedicated Meeting Portal Worker."},400,corsHeaders(request));
  const invitationId = cleanId(data.invitationId || "");
  if (!invitationId) return json({ok:false,error:"Invitation ID is required."},400,corsHeaders(request));
  const invitation = await getFirestoreDocument(env, `invitations/${invitationId}`, claims.token);
  if (!invitation) return json({ok:false,error:"Invitation record was not found."},404,corsHeaders(request));
  const fields=invitation.fields||{};
  const forceResend=data.forceResend===true;
  const priorDeliveryStatus=String(fields.deliveryStatus?.stringValue||"").trim().toLowerCase();
  const priorTokenHash=String(fields.invitationTokenHash?.stringValue||"").trim();
  // Duplicate initial requests must reuse the existing activation state. Only the
  // explicit Resend action may rotate the invitation secret.
  if(priorTokenHash&&!forceResend&&priorDeliveryStatus==="sent"){
    return json({ok:true,email:fields.email?.stringValue||"",deliveryStatus:"Sent",alreadySent:true},200,corsHeaders(request));
  }
  if(priorTokenHash&&!forceResend&&priorDeliveryStatus==="queued"&&isInvitationQueueActive(fields.deliveryQueuedAt?.timestampValue)){
    return json({ok:true,email:fields.email?.stringValue||"",deliveryStatus:"Queued",alreadyProcessing:true,message:"Invitation delivery is still processing; email delivery is not yet confirmed."},202,corsHeaders(request));
  }
  // A worker interruption can leave a record permanently Queued. After the
  // bounded lease expires (or when legacy records have no queue timestamp),
  // allow this request to issue a fresh token and retry SMTP delivery.
  const email=validateRecipient(fields.email?.stringValue||"");
  if(!email) return json({ok:false,error:"Invalid recipient"},400,corsHeaders(request));
  const name=String(fields.name?.stringValue||"").trim();
  const role=String(fields.role?.stringValue||"IRPA Member").trim();
  if(!admin?.fields?.active?.booleanValue)return json({ok:false,error:"Administrator access is required to send this member invitation."},403,corsHeaders(request));
  const appUrl=String(env.IRPA_APP_URL||"https://irpa-digital-board-governance.web.app").replace(/\/$/,"");
  const invitationSecret=randomBase64Url(32);
  const invitationTokenHash=await sha256Hex(invitationSecret);
  const invitationExpiresAt=new Date(Date.now()+72*60*60*1000).toISOString();
  const link=`${appUrl}/?invitationToken=${encodeURIComponent(invitationId+"."+invitationSecret)}`;
  await updateFirestoreDocument(env,`invitations/${invitationId}`,claims.token,{
    invitationTokenHash:{stringValue:invitationTokenHash},invitationTokenVersion:{stringValue:"2"},invitationExpiresAt:{timestampValue:invitationExpiresAt},invitationRedeemedAt:{nullValue:null},invitationRedeemedUid:{nullValue:null},
    deliveryStatus:{stringValue:"Queued"},deliveryQueuedAt:{timestampValue:new Date().toISOString()},deliveryError:{stringValue:""},deliveryProvider:{stringValue:"IRPA Mail Server via Cloudflare Worker"}
  },["invitationTokenHash","invitationTokenVersion","invitationExpiresAt","invitationRedeemedAt","invitationRedeemedUid","deliveryStatus","deliveryQueuedAt","deliveryError","deliveryProvider"]);
  const message=buildInvitationMessage({name:name||"Member",link,username:email});
  try{
    const result=await sendInvitationEmail({email,name:name||"Member",link,smtpSend:async ({to,subject,text,html})=>smtpSend(env,{to,subject,text,html}),logger:{error:(label,meta)=>console.error(label,{recipientDomain:recipientDomain(email),attempt:meta?.attempt})}});
    const sentAt=new Date().toISOString();
    const messageId=result?.messageId||result;
    await updateFirestoreDocument(env,`invitations/${invitationId}`,claims.token,{status:{stringValue:"Sent"},deliveryStatus:{stringValue:"Sent"},deliverySentAt:{timestampValue:sentAt},deliveryError:{stringValue:""},deliveryMessageId:{stringValue:String(messageId||"")} },["status","deliveryStatus","deliverySentAt","deliveryError","deliveryMessageId"]);
    return json({ok:true,email,deliveryStatus:"Sent",sentAt,messageId,message},200,corsHeaders(request));
  }catch(error){
    const failedAt=new Date().toISOString(), safeError=safeMailError(error);
    // Preserve the provider failure even if Firestore refuses the status write.
    // Previously, a failed status update escaped this catch and masked the SMTP
    // error, leaving the register at "Preparing" with no useful diagnostic.
    try {
      await updateFirestoreDocument(env,`invitations/${invitationId}`,claims.token,{status:{stringValue:"Failed"},deliveryStatus:{stringValue:"Failed"},deliveryFailedAt:{timestampValue:failedAt},deliveryError:{stringValue:safeError}},["status","deliveryStatus","deliveryFailedAt","deliveryError"]);
    } catch (statusError) {
      console.error("IRPA invitation failure status could not be saved",{
        recipientDomain:recipientDomain(email),
        statusError:safeMailError(statusError)
      });
    }
    console.error("IRPA member invitation delivery failed",{recipientDomain:recipientDomain(email),error:safeError});
    return json({ok:false,error:safeError,code:"EMAIL_PROVIDER_FAILED",deliveryStatus:"Failed"},502,corsHeaders(request));
  }
}

async function sendSignatureInvitation(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  await enforceMailRateLimit(env, claims.user_id);
  const data = await request.json();
  const envelopeId = cleanId(data.envelopeId || "");
  const signerUid = cleanId(data.signerUid || "");
  if (!envelopeId || !signerUid) return json({ok:false,error:"Envelope ID and signer UID are required."},400,corsHeaders(request));
  const envelope = await getFirestoreDocument(env, `signatureEnvelopes/${envelopeId}`, await getFirestoreAdminAccessToken(env));
  if (!envelope) return json({ok:false,error:"The signing envelope was not found."},404,corsHeaders(request));
  const fields = envelope.fields || {};
  const recipients = firestoreMapArray(fields.recipients);
  const recipient = recipients.find(x => String(x.uid || "") === signerUid);
  if (!recipient) return json({ok:false,error:"The selected signer is not a participant in this envelope."},403,corsHeaders(request));
  const ownerUid = String(fields.ownerUid?.stringValue || fields.senderUid?.stringValue || "");
  const currentSignerUid = String(fields.currentSignerUid?.stringValue || "");
  if (claims.user_id !== ownerUid && claims.user_id !== currentSignerUid) {
    return json({ok:false,error:"Only the document owner or the currently released signer may send this signing invitation."},403,corsHeaders(request));
  }
  const email = normalizeRecipientEmail(recipient.email || data.signerEmail || "");
  const name = String(recipient.name || data.signerName || "").trim();
  const role = String(recipient.role || data.role || "Signer").trim();
  const subject = validateMailHeader("IRPA Digital Board Governance — Signature Invitation", "Subject");
  const appUrl = String(env.IRPA_APP_URL || "https://irpa-digital-board-governance.web.app").replace(/\/$/,"");
  const link = `${appUrl}/?signEnvelope=${encodeURIComponent(envelopeId)}`;
  const text = `Dear ${name || "IRPA Signer"},\n\nYou have been invited to participate in a document-signing workflow in the IRPA Digital Board Governance System.\n\nAssigned action: ${role}\n\nOpen the secure signing invitation:\n${link}\n\nRegards,\nIRPA Administration`;
  const htmlBody = `<!doctype html><html><body style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937"><h2>IRPA Digital Board Governance</h2><p>Dear ${escapeMailHtml(name || "IRPA Signer")},</p><p>You have been invited to participate in a document-signing workflow.</p><p><strong>Assigned action:</strong> ${escapeMailHtml(role)}</p><p><a href="${escapeMailHtml(link)}">Open Secure Signing Invitation</a></p><p>Regards,<br>IRPA Administration</p></body></html>`;
  const queuedAt = new Date().toISOString();
  await updateFirestoreDocument(env, `signatureEnvelopes/${envelopeId}`, await getFirestoreAdminAccessToken(env), {
    invitationDeliveryStatus:{stringValue:"Queued"},
    invitationDeliveryQueuedAt:{timestampValue:queuedAt},
    invitationDeliveryError:{stringValue:""}
  }, ["invitationDeliveryStatus","invitationDeliveryQueuedAt","invitationDeliveryError"]);
  try {
    const messageId = await sendWithRetry(
      () => smtpSend(env,{to:email,subject,text,html:htmlBody}),
      { onFailure: async (error, attempt) => console.error("IRPA signature invitation SMTP failure", {recipientDomain:recipientDomain(email),attempt,error:safeMailError(error)}) }
    );
    const sentAt = new Date().toISOString();
    await updateFirestoreDocument(env, `signatureEnvelopes/${envelopeId}`, await getFirestoreAdminAccessToken(env), {
      invitationStatus:{stringValue:"Sent"},
      invitationDeliveryStatus:{stringValue:"Sent"},
      invitationSentAt:{timestampValue:sentAt},
      invitationDeliverySentAt:{timestampValue:sentAt},
      invitationDeliveryError:{stringValue:""},
      invitationDeliveryMessageId:{stringValue:String(messageId)}
    }, ["invitationStatus","invitationDeliveryStatus","invitationSentAt","invitationDeliverySentAt","invitationDeliveryError","invitationDeliveryMessageId"]);
    return json({ok:true,envelopeId,signerUid,email,deliveryStatus:"Sent",sentAt,messageId},200,corsHeaders(request));
  } catch (error) {
    const failedAt = new Date().toISOString();
    const safeError = safeMailError(error);
    await updateFirestoreDocument(env, `signatureEnvelopes/${envelopeId}`, await getFirestoreAdminAccessToken(env), {
      invitationStatus:{stringValue:"Failed"},
      invitationDeliveryStatus:{stringValue:"Failed"},
      invitationDeliveryFailedAt:{timestampValue:failedAt},
      invitationDeliveryError:{stringValue:safeError}
    }, ["invitationStatus","invitationDeliveryStatus","invitationDeliveryFailedAt","invitationDeliveryError"]);
    console.error("IRPA signature invitation delivery failed", {recipientDomain:recipientDomain(email),error:safeError});
    throw error;
  }
}

async function enforceMailRateLimit(env, uid) {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid) throw new Error("Authenticated user is required.");
  const key = `mail-rate:${cleanUid}:${Math.floor(Date.now()/3600000)}`;
  const current = Number(await env.DRIVE_KV.get(key) || 0);
  if (current >= 10) throw new Error("Mail invitation rate limit reached. Please wait before sending more invitations.");
  await env.DRIVE_KV.put(key, String(current + 1), { expirationTtl: 3700 });
}

async function enforceServiceMailRateLimit(env, recipient) {
  if (!env?.DRIVE_KV) throw new Error("Email rate-limit storage is unavailable.");
  const address = String(recipient || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new Error("Invalid recipient.");
  const hour = Math.floor(Date.now() / 3600000);
  const recipientHash = await sha256Hex(address);
  const limits = [
    { key: "server-mail-recipient:" + recipientHash + ":" + hour, maximum: 10 },
    { key: "server-mail-global:" + hour, maximum: 200 }
  ];
  for (const limit of limits) {
    const count = Number(await env.DRIVE_KV.get(limit.key) || 0);
    if (!Number.isFinite(count) || count >= limit.maximum) {
      throw Object.assign(new Error("Server email rate limit reached."), { status:429 });
    }
  }
  for (const limit of limits) {
    const count = Number(await env.DRIVE_KV.get(limit.key) || 0);
    await env.DRIVE_KV.put(limit.key, String(count + 1), { expirationTtl: 3700 });
  }
}


async function writeSmtpSelfcheckAudit(env, claims, event) {
  const token = await getFirestoreAdminAccessToken(env);
  const auditId = "smtp-selfcheck-" + Date.now() + "-" + crypto.randomUUID();
  const fields = {
    action:{stringValue:"SMTP_SELF_CHECK_STAGE"},
    actorUid:{stringValue:String(claims?.user_id || "")},
    stageCode:{stringValue:String(event.stageCode || "UNKNOWN")},
    outcome:{stringValue:String(event.outcome || "failure")},
    smtpReplyCategory:{stringValue:String(event.smtpReplyCategory || "UNKNOWN")},
    createdAt:{timestampValue:new Date().toISOString()}
  };
  const response = await fetch("https://firestore.googleapis.com/v1/projects/" + getFirebaseProjectId(env) + "/databases/(default)/documents/audit?documentId=" + encodeURIComponent(auditId), {
    method:"POST", headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"}, body:JSON.stringify({fields})
  });
  if (!response.ok) throw new Error("Unable to persist SMTP self-check audit event.");
  return {auditId};
}




async function smtpSend(env,{to,subject,text,html,attachments=[],onStage,fromName="IRPA Administration",messageId=null}) {
  let smtpConfig;
  try{smtpConfig=resolveSmtpConfiguration(env);}catch(error){if(!error?.stageCode)error.stageCode="SMTP_CONNECT";throw error;}
  const toEmail=normalizeRecipientEmail(to);
  const cleanSubject=validateMailHeader(subject,"Subject");
  const safeFromName=validateMailHeader(fromName||"IRPA Administration","From name").replace(/"/g,"");
  const fromHeader='"'+safeFromName+'" <'+smtpConfig.from+'>';
  const generatedMessageId=messageId||"<"+crypto.randomUUID()+"@"+(String(smtpConfig.from).split("@")[1]||"irpa.or.tz")+">";
  if(!/^<[^<>\s@]+@irpa\.or\.tz>$/.test(generatedMessageId))throw new Error("Invalid signing email Message-ID.");
  const reportStage=async(stage,outcome,category)=>onStage?.(stage,outcome,stage==="SUBMIT"&&outcome==="success"?"ACCEPTED":category,{messageId:generatedMessageId,smtpReplyCategory:stage==="SUBMIT"&&outcome==="success"?"ACCEPTED":category||"UNKNOWN"});
  const envelope=await runEmailStage("BUILD_MESSAGE",()=>buildSmtpRecipientEnvelope({from:fromHeader,to:toEmail,subject:cleanSubject,text,html,attachments}),reportStage);
  const mime=envelope.mime.replace(/\r\n\r\n/,"\r\nMessage-ID: "+generatedMessageId+"\r\nDate: "+new Date().toUTCString()+"\r\n\r\n");
  if(env.SMTP_MOCK==="success"){
    for(const stage of ["SMTP_CONNECT","SMTP_AUTH","RCPT_ACCEPTED","SUBMIT"])try{await reportStage(stage,"success")}catch{}
    return "250 MOCK ACCEPTED";
  }
  if(env.SMTP_MOCK==="fail")return runEmailStage("SMTP_CONNECT",async()=>{throw new Error("SMTP provider unavailable.")},reportStage);
  if(!smtpConfig.password)return runEmailStage("SMTP_AUTH",async()=>{throw new Error("SMTP authentication is unavailable.")},reportStage);
  let socket,reader,writer,buffer="";
  async function readResponse(){
    while(true){
      const {value,done}=await reader.read();
      if(done)throw new Error("SMTP server closed the connection.");
      buffer+=new TextDecoder().decode(value);
      const lines=buffer.split("\r\n");buffer=lines.pop()||"";
      for(const line of lines){
        if(/^\d{3} /.test(line)){
          const code=Number(line.slice(0,3));
          if(code>=400){const failure=new Error("IRPA SMTP error "+code);failure.smtpReplyCategory=classifySmtpReplyCategory(new Error(line));throw failure;}
          return line;
        }
      }
    }
  }
  async function command(value,expectedClass){
    await writer.write(new TextEncoder().encode(value+"\r\n"));
    const line=await readResponse();
    if(expectedClass&&!line.startsWith(String(expectedClass)))throw new Error("Unexpected SMTP response.");
    return line;
  }
  try{
    await runEmailStage("SMTP_CONNECT",async()=>{
      const {connect}=await import("cloudflare:sockets");
      socket=connect({hostname:smtpConfig.host,port:smtpConfig.port},{secureTransport:"on"});
      reader=socket.readable.getReader();
      writer=socket.writable.getWriter();
      await readResponse();
      await command("EHLO irpa-digital-board-governance","2");
    },reportStage);
    await runEmailStage("SMTP_AUTH",()=>authenticateSmtpPlain({
      username:smtpConfig.username,
      password:smtpConfig.password,
      writeLine:async line=>writer.write(new TextEncoder().encode(line+"\r\n")),
      readResponse,
      command
    }),reportStage);
    await runEmailStage("RCPT_ACCEPTED",async()=>{
      await command("MAIL FROM:<"+smtpConfig.from+">","2");
      await command(envelope.rcptCommand,"2");
    },reportStage);
    const accepted=await runEmailStage("SUBMIT",async()=>{
      await command("DATA","3");
      await writer.write(new TextEncoder().encode(mime+"\r\n.\r\n"));
      const response=await readResponse();
      if(!response.startsWith("2"))throw new Error("SMTP message was not accepted.");
      return response;
    },reportStage);
    try{await command("QUIT","2")}catch{}
    return accepted;
  }finally{
    try{reader?.releaseLock()}catch{}
    try{writer?.releaseLock()}catch{}
    try{socket?.close()}catch{}
  }
}

async function getMySignatureCopyAccess(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const body = await request.json().catch(() => ({}));
  const recordId = String(body.recordId || "").trim();
  if (!/^[A-Za-z0-9_-]{3,240}$/.test(recordId)) {
    return {response:json({ok:false,error:"A valid personal document record ID is required."},400,corsHeaders(request))};
  }
  const adminToken = await getFirestoreAdminAccessToken(env);
  const raw = await getFirestoreDocument(env, "signatures/" + recordId, adminToken);
  if (!raw) return {response:json({ok:false,error:"The personal signed-document copy was not found."},404,corsHeaders(request))};
  const record = firestoreDocumentToPlain(raw) || {};
  if (String(record.signerUid || "") !== String(claims.user_id || "")) {
    return {response:json({ok:false,error:"You are not authorized to access this personal copy."},403,corsHeaders(request))};
  }
  if (record.personalCopyDeleted === true) {
    return {response:json({ok:false,error:"This personal copy has already been deleted."},404,corsHeaders(request))};
  }
  const fileId = String(record.signerArchiveFileId || "").trim();
  const gatewayEnvelopeId = String(record.gatewayEnvelopeId || "").trim();
  const finalHash = String(record.gatewayDocumentHash || "").trim();
  if (!fileId || !gatewayEnvelopeId || !/^[a-f0-9]{64}$/i.test(finalHash)) {
    return {response:json({ok:false,error:"The personal copy record is incomplete."},409,corsHeaders(request))};
  }
  const accessToken = await getDriveAccessToken(env);
  let metadata;
  try {
    metadata = await driveFetch(env, accessToken, "/drive/v3/files/" + encodeURIComponent(fileId) + "?fields=id,name,mimeType,size,description,trashed");
  } catch {
    return {response:json({ok:false,error:"The personal copy is no longer available in its archive."},404,corsHeaders(request))};
  }
  const description = parseDescription(metadata.description || "");
  const validPersonalCopy = description.archive === "my-documents"
    && description.state === "Final Completed Document"
    && description.copyKind && ["owner-copy","signer-copy"].includes(description.copyKind)
    && String(description.envelopeId || "") === gatewayEnvelopeId
    && String(description.recipientUid || "") === String(claims.user_id || "")
    && String(description.finalHash || "") === finalHash
    && String(metadata.mimeType || "") === "application/pdf"
    && metadata.trashed !== true;
  if (!validPersonalCopy) {
    return {response:json({ok:false,error:"The requested file is not the authenticated user's personal completed-document copy."},403,corsHeaders(request))};
  }
  const portalEnvelope = record.envelopeId
    ? firestoreDocumentToPlain(await getFirestoreDocument(env, "signatureEnvelopes/" + String(record.envelopeId), adminToken))
    : null;
  const authoritativeFileId = String(portalEnvelope?.signedPdfReference || "");
  if (authoritativeFileId && authoritativeFileId === fileId) {
    return {response:json({ok:false,error:"The authoritative executed document cannot be deleted as a personal copy."},409,corsHeaders(request))};
  }
  return {claims,record,recordId,fileId,finalHash,accessToken,adminToken,metadata};
}

async function downloadMySignatureCopy(request, env) {
  const access = await getMySignatureCopyAccess(request, env);
  if (access.response) return access.response;
  const media = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(access.fileId) + "?alt=media", {
    headers:{Authorization:"Bearer " + access.accessToken}
  });
  if (!media.ok) return json({ok:false,error:"Google Drive could not retrieve your personal signed-document copy."},502,corsHeaders(request));
  const bytes = new Uint8Array(await media.arrayBuffer());
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
  const actualHash = Array.from(digest).map(value=>value.toString(16).padStart(2,"0")).join("");
  if (actualHash !== access.finalHash) return json({ok:false,error:"The personal copy failed its completed-document integrity check."},409,corsHeaders(request));
  return json({ok:true,fileName:access.metadata.name||"completed-signed-document.pdf",contentType:"application/pdf",finalHash:actualHash,base64:uint8ToBase64(bytes)},200,corsHeaders(request));
}

async function deleteMySignatureCopy(request, env) {
  const access = await getMySignatureCopyAccess(request, env);
  if (access.response) return access.response;
  const deleted = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(access.fileId), {
    method:"DELETE",
    headers:{Authorization:"Bearer " + access.accessToken}
  });
  if (!deleted.ok && deleted.status !== 404) {
    return json({ok:false,error:"Google Drive could not delete your personal copy."},502,corsHeaders(request));
  }
  const deletedAt = new Date().toISOString();
  const fields = {
    personalCopyDeleted:{booleanValue:true},
    personalCopyDeletedAt:{timestampValue:deletedAt},
    personalCopyDeletedByUid:{stringValue:String(access.claims.user_id)}
  };
  await updateFirestoreDocument(env,"signatures/" + access.recordId,access.adminToken,fields,Object.keys(fields));
  return json({ok:true,deleted:true,recordId:access.recordId,deletedAt,authoritativeDocumentRetained:true,auditTrailRetained:true},200,corsHeaders(request));
}

async function deleteDriveFile(request, env) {
  const claims = await authenticateFirebaseRequest(request, env);
  const data = await request.json();

  const fileId = String(data.fileId || "").trim();
  const documentId = String(data.documentId || "").trim();

  if (!fileId) {
    return json(
      { ok: false, error: "Google Drive file ID is required." },
      400,
      corsHeaders(request)
    );
  }

  if (!documentId) {
    return json(
      { ok: false, error: "Firestore document ID is required." },
      400,
      corsHeaders(request)
    );
  }

  const admin = await getFirestoreDocument(
    env,
    `adminProfiles/${claims.user_id}`,
    await getFirestoreAdminAccessToken(env)
  );

  if (!admin?.fields?.active?.booleanValue) {
    return json(
      { ok: false, error: "Administrator authorization is required." },
      403,
      corsHeaders(request)
    );
  }

  const document = await getFirestoreDocument(
    env,
    `documents/${documentId}`,
    await getFirestoreAdminAccessToken(env)
  );

  if (!document) {
    return json(
      { ok: false, error: "The controlled document record was not found." },
      404,
      corsHeaders(request)
    );
  }

  const storedFileId = document?.fields?.fileId?.stringValue || "";

  if (!storedFileId || storedFileId !== fileId) {
    return json(
      { ok: false, error: "The supplied Drive file does not match the controlled document record." },
      409,
      corsHeaders(request)
    );
  }

  const accessToken = await getDriveAccessToken(env);

  const metadata = await driveFetch(
    env,
    accessToken,
    `/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,description,trashed`
  );

  const description = parseDescription(metadata.description);

  if (!description?.irpaGovernance) {
    return json(
      { ok: false, error: "The requested file is not an IRPA governance document." },
      403,
      corsHeaders(request)
    );
  }

  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    }
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Google Drive deletion failed (${response.status}): ${errorText.slice(0, 500)}`
    );
  }

  return json(
    {
      ok: true,
      fileId,
      fileName: metadata.name || "Document",
      documentId,
      deletedByUid: claims.user_id
    },
    200,
    corsHeaders(request)
  );
}



async function signatureDriveHealthRoute(request, env) {
  const headers = corsHeaders(request);
  if (request.method === "OPTIONS") return new Response(null, { headers });
  if (request.method !== "GET") return json({ statusClass: "error", classification: "method_not_allowed" }, 405, headers);
  let claims;
  try {
    claims = await authenticateFirebaseRequest(request, env);
  } catch {
    return json({ statusClass: "error", classification: "authentication_required" }, 401, headers);
  }
  let adminProfile = null;
  try { adminProfile = await getFirestoreDocument(env, `adminProfiles/${claims.user_id}`, claims.token); } catch {}
  if (claims.firebaseClaims?.admin !== true && adminProfile?.fields?.active?.booleanValue !== true) {
    return json({ statusClass: "error", classification: "administrator_required" }, 403, headers);
  }
  try {
    await getDriveAccessToken(env);
    return json({ statusClass: "ok", classification: "ok" }, 200, headers);
  } catch (error) {
    const message = String(error?.message || "").toLowerCase();
    let classification = "refresh_failed";
    if (!env.DRIVE_KV || !env.GOOGLE_DRIVE_CLIENT_ID || !env.GOOGLE_DRIVE_CLIENT_SECRET || !env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY) classification = "missing_binding";
    else if (message.includes("invalid_grant")) classification = "invalid_grant";
    else if (message.includes("invalid_client")) classification = "invalid_client";
    else if (message.includes("not yet been authorized") || message.includes("refresh token")) classification = "missing_refresh_token";
    else if (message.includes("fetch") || message.includes("network") || message.includes("timeout")) classification = "network";
    return json({ statusClass: "error", classification }, 503, headers);
  }
}

async function getDriveAccessToken(env) {
  const stored = await env.DRIVE_KV.get("google-drive-refresh-token", "json");
  if (!stored?.encrypted) throw new Error("Google Drive has not yet been authorized.");

  const refreshToken = await decryptText(stored.encrypted, env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_DRIVE_CLIENT_ID,
      client_secret: env.GOOGLE_DRIVE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    })
  });
  const tokens = await response.json();
  if (!response.ok || !tokens.access_token) {
    const providerCode = String(tokens.error || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
    throw new Error(providerCode || tokens.error_description || "Google Drive access token refresh failed.");
  }
  return tokens.access_token;
}

async function ensureSignatureFolderPermission(env, accessToken, folderId, email) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (!folderId || !normalizedEmail) return false;

  try {
    const listed = await driveFetch(
      env,
      accessToken,
      `/drive/v3/files/${encodeURIComponent(folderId)}/permissions?fields=permissions(id,type,emailAddress,role)&pageSize=100`
    );
    const existing = (listed.permissions || []).find(
      p => p.type === "user" && String(p.emailAddress || "").trim().toLowerCase() === normalizedEmail
    );
    if (existing) return true;

    await driveFetch(
      env,
      accessToken,
      `/drive/v3/files/${encodeURIComponent(folderId)}/permissions?sendNotificationEmail=false&supportsAllDrives=true`,
      {
        method: "POST",
        body: JSON.stringify({
          type: "user",
          role: "reader",
          emailAddress: normalizedEmail
        })
      }
    );
    return true;
  } catch (error) {
    console.warn("Signature folder sharing was not completed", normalizedEmail, error?.message || error);
    return false;
  }
}

async function findOrCreateFolder(env, accessToken, name, parentId = null, descriptionData = null) {
  const safeName = name.replace(/'/g, "\\'");
  const q = [
    `name='${safeName}'`,
    "mimeType='application/vnd.google-apps.folder'",
    "trashed=false",
    parentId ? `'${parentId}' in parents` : "'root' in parents"
  ].filter(Boolean).join(" and ");
  const listed = await driveFetch(env, accessToken, `/drive/v3/files?q=${encodeURIComponent(q)}&spaces=drive&pageSize=10&fields=files(id,name,parents)`);
  if (listed.files?.[0]?.id) return listed.files[0].id;

  const created = await driveFetch(env, accessToken, "/drive/v3/files", {
    method: "POST",
    body: JSON.stringify({
      name,
      mimeType: "application/vnd.google-apps.folder",
      ...(parentId ? { parents: [parentId] } : {}),
      description: JSON.stringify(descriptionData || { irpaGovernanceFolder: true })
    })
  });
  return created.id;
}

async function driveFetch(env, accessToken, path, options = {}) {
  const response = await fetch(`https://www.googleapis.com${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!response.ok) throw new Error(data.error?.message || "Google Drive API request failed.");
  return data;
}

async function authenticateFirebaseRequest(request, env, options = {}) {
  const header = request.headers.get("Authorization") || "";
  const match = header.match(/^Bearer\s+([^\s]+)$/i);
  if (!match) {
    const error = new Error("Firebase authentication is required.");
    error.status = 401;
    error.code = "TOKEN_INVALID";
    error.requestId = crypto.randomUUID();
    throw error;
  }

  let payload;
  try {
    const jwks = await getFirebaseJwks();
    const keySet = createLocalJWKSet({ keys: Object.values(jwks) });
    const verified = await jwtVerify(match[1], keySet, {
      issuer: `https://securetoken.google.com/${getFirebaseProjectId(env)}`,
      audience: getFirebaseProjectId(env),
      algorithms: ["RS256"],
      requiredClaims: ["exp", "sub", "aud", "iss"],
      clockTolerance: 5
    });
    payload = verified.payload;
  } catch (cause) {
    const error = new Error("Firebase ID token is invalid, expired, or not issued for this production project.");
    error.status = 401;
    error.code = "TOKEN_INVALID";
    error.requestId = crypto.randomUUID();
    error.cause = cause;
    throw error;
  }

  const uid = String(payload.user_id || payload.sub || "").trim();
  if (!uid || uid !== String(payload.sub || "").trim()) {
    const error = new Error("Firebase ID token subject is invalid.");
    error.status = 401;
    error.code = "TOKEN_INVALID";
    throw error;
  }
  const claims = {
    token: match[1],
    user_id: uid,
    email: typeof payload.email === "string" ? payload.email : null,
    firebaseClaims: {
      admin: payload.admin === true,
      irpaRoles: Array.isArray(payload.irpaRoles) ? payload.irpaRoles : [],
      name: payload.name || "",
      phoneNumber: payload.phone_number || "",
      emailDeliveryService: payload.irpaEmailDeliveryService === true,
      emailVerified: payload.email_verified === true,
      signInSecondFactor: String(payload.firebase?.sign_in_second_factor || ""),
      signInProvider: String(payload.firebase?.sign_in_provider || "")
    }
  };
  if (options.skipActivation !== true) await assertActivatedPortalUser(claims, env);
  return claims;
}

async function assertActivatedPortalUser(claims, env) {
  try {
    const identity = await resolveActivatedIdentity({
      env, claims, getFirestoreAdminAccessToken, getFirestoreDocument,
      getInstitutionalProfileForUser, getFirestoreDocumentsByEmail
    });
    if (identity.activated) return;
    const error = new Error("IRPA_INVITATION_FAILURE:PORTAL_ACTIVATION_REQUIRED");
    error.status = 403;
    error.code = "NOT_ACTIVATED";
    error.requestId = crypto.randomUUID();
    throw error;
  } catch (cause) {
    if (cause?.code === "NOT_ACTIVATED") throw cause;
    const capacity = isFirestoreCapacityFailure(cause);
    const error = new Error(capacity
      ? "IRPA identity verification service is temporarily at capacity."
      : "Portal activation profile lookup failed.");
    error.status = 503;
    error.code = capacity ? "PROFILE_LOOKUP_CAPACITY" : "PROFILE_LOOKUP_FAILED";
    error.requestId = crypto.randomUUID();
    error.cause = cause;
    throw error;
  }
}

async function queryFirestoreByEmail(env, collectionName, fieldName, email, firebaseToken) {
  const value = String(email || "").trim().toLowerCase();
  if (!value) return [];
  const response = await fetch(`https://firestore.googleapis.com/v1/projects/${getFirebaseProjectId(env)}/databases/(default)/documents:runQuery`, {
    method:"POST",
    headers:{"Authorization":`Bearer ${firebaseToken}`,"Content-Type":"application/json"},
    body:JSON.stringify({
      structuredQuery:{
        from:[{collectionId:collectionName}],
        where:{fieldFilter:{field:{fieldPath:fieldName},op:"EQUAL",value:{stringValue:value}}},
        limit:10
      }
    })
  });
  if (!response.ok) {
    if (response.status === 403) return [];
    throw new Error("Unable to query the IRPA registration records.");
  }
  const rows=await response.json();
  return Array.isArray(rows)?rows:[];
}

function firestoreDocumentToPlain(document) {
  if (!document?.fields) return null;
  const convert = field => {
    if (!field) return null;
    if ("stringValue" in field) return field.stringValue;
    if ("booleanValue" in field) return field.booleanValue;
    if ("integerValue" in field) return Number(field.integerValue);
    if ("doubleValue" in field) return field.doubleValue;
    if ("timestampValue" in field) return field.timestampValue;
    if ("nullValue" in field) return null;
    if ("arrayValue" in field) return (field.arrayValue.values || []).map(convert);
    if ("mapValue" in field) return Object.fromEntries(Object.entries(field.mapValue.fields || {}).map(([k,v])=>[k,convert(v)]));
    return null;
  };
  return Object.fromEntries(Object.entries(document.fields).map(([k,v])=>[k,convert(v)]));
}
 
async function getFirestoreDocumentsByField(env, collectionName, fieldName, value, firebaseToken, limit = 100) {
  if (value === null || value === undefined || String(value) === "") return [];
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${getFirebaseProjectId(env)}/databases/(default)/documents:runQuery`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${firebaseToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId: collectionName }],
        where: { fieldFilter: { field: { fieldPath: fieldName }, op: "EQUAL", value: { stringValue: String(value) } } },
        limit: Math.min(100, Math.max(1, Number(limit) || 100))
      }})
    }
  );
  if (!response.ok) {
    const error = new Error("Unable to query the Firestore register.");
    error.status = response.status;
    error.code = "firestore-query-" + response.status;
    throw error;
  }
  const rows = await response.json();
  return rows.filter(row => row.document).map(row => row.document);
}

async function getFirestoreDocumentsByFieldIn(env, collectionName, fieldName, values, firebaseToken, limit = 500) {
  const options = [...new Set((Array.isArray(values) ? values : []).map(value => String(value ?? "").trim()).filter(Boolean))];
  if (!options.length) return [];
  if (options.length > 30) throw new Error("Firestore IN queries support at most 30 values.");
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${getFirebaseProjectId(env)}/databases/(default)/documents:runQuery`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${firebaseToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId: collectionName }],
        where: { fieldFilter: {
          field: { fieldPath: fieldName },
          op: "IN",
          value: { arrayValue: { values: options.map(value => ({ stringValue: value })) } }
        } },
        limit: Math.min(1000, Math.max(1, Number(limit) || 500))
      }})
    }
  );
  if (!response.ok) {
    const error = new Error("Unable to query the Firestore register.");
    error.status = response.status;
    error.code = "firestore-query-in-" + response.status;
    throw error;
  }
  const rows = await response.json();
  return rows.filter(row => row.document).map(row => row.document);
}

async function getFirestoreDocumentsByEmail(env, collectionName, email, firebaseToken) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (!normalizedEmail) return [];
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${getFirebaseProjectId(env)}/databases/(default)/documents:runQuery`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${firebaseToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collectionName }],
          where: {
            fieldFilter: {
              field: { fieldPath: "email" },
              op: "EQUAL",
              value: { stringValue: normalizedEmail }
            }
          },
          limit: 5
        }
      })
    }
  );
  if (!response.ok) {
    const failure = await response.clone().json().catch(() => ({}));
    const googleError = failure?.error || {};
    const code = String(googleError.status || "UNKNOWN").replaceAll("\r", " ").replaceAll("\n", " ").slice(0, 80);
    const message = String(googleError.message || "No Firestore error message returned").replaceAll("\r", " ").replaceAll("\n", " ").slice(0, 240);
    const error = new Error("Firestore " + collectionName + " email lookup failed: HTTP " + response.status + " " + code + " " + message);
    error.status = response.status;
    error.code = code;
    throw error;
  }
  const rows = await response.json();
  return rows.filter(row => row.document).map(row => row.document);
}

async function getInstitutionalProfileForUser(env, claims, token = claims?.token) {
  const uid = String(claims?.user_id || claims?.uid || "").trim();
  if (!uid) return { memberRecord: null, employeeRecord: null };
  const [directMember, directEmployee] = await Promise.all([
    getFirestoreDocument(env, `members/${uid}`, token),
    getFirestoreDocument(env, `employees/${uid}`, token)
  ]);
  const [memberCandidates, employeeCandidates] = await Promise.all([
    directMember ? Promise.resolve([directMember]) : getFirestoreDocumentsByField(env, "members", "uid", uid, token, 10),
    directEmployee ? Promise.resolve([directEmployee]) : getFirestoreDocumentsByField(env, "employees", "uid", uid, token, 10)
  ]);
  const owned = documents => documents.filter(document => {
    const record = firestoreDocumentToPlain(document) || {};
    const id = String(document?.name || "").split("/").pop();
    // Accept only explicit Firebase-owner UID fields or the deterministic UID
    // document ID. Never infer profile ownership from email or display name.
    return [record.uid, record.firebaseUid, record.authUid, record.userUid, record.ownerUid, record.subjectUid, id]
      .some(value => String(value || "").trim() === uid);
  });
  return {
    memberRecord: owned(memberCandidates)[0] || null,
    employeeRecord: owned(employeeCandidates)[0] || null
  };
}

function isActiveResearchArchiveAuthority(memberRecord, employeeRecord, adminRecord) {
  if (adminRecord?.fields?.active?.booleanValue === true) return true;
  return [memberRecord, employeeRecord].map(firestoreDocumentToPlain).filter(Boolean).some(profile => {
    const active = [profile.status, profile.employmentStatus, profile.registrationStatus].some(value => ["Active", "Activated"].includes(String(value || "")));
    if (!active) return false;
    const department = String(profile.department || "").trim().toLowerCase();
    const roles = [profile.role, ...(Array.isArray(profile.roles) ? profile.roles : []),
      ...(Array.isArray(profile.assignedRoles) ? profile.assignedRoles : []),
      ...(Array.isArray(profile.selectedRoles) ? profile.selectedRoles : []),
      ...(Array.isArray(profile.roleAssignments) ? profile.roleAssignments : [])]
      .filter(Boolean).flatMap(value => String(value).split(",").map(item => item.trim().toLowerCase()).filter(Boolean));
    return department.includes("research") || roles.some(role => role.includes("research"));
  });
}

function isResearchArchiveRequest(documentType, archiveCategory) {
  return String(documentType || "").trim() === "Research Archive" ||
    String(archiveCategory || "").trim() === "Research Documents";
}

function base64UrlEncodeBytes(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlEncodeText(value) {
  return base64UrlEncodeBytes(new TextEncoder().encode(value));
}

function pemPrivateKeyBytes(pem) {
  const body = String(pem || "").replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  if (!body) throw new Error("Privileged Firestore identity is not configured.");
  const binary = atob(body);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

let firestoreAdminTokenCache = { token: "", expiresAt: 0 };

async function getFirestoreAdminAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (firestoreAdminTokenCache.token && firestoreAdminTokenCache.expiresAt > now + 60) {
    return firestoreAdminTokenCache.token;
  }
  let diagnosticStep = "token creation";
  let serviceAccount;
  try {
    const storedCredential = env.FIREBASE_SERVICE_ACCOUNT && typeof env.FIREBASE_SERVICE_ACCOUNT.get === "function"
      ? await env.FIREBASE_SERVICE_ACCOUNT.get()
      : env.FIREBASE_SERVICE_ACCOUNT_JSON;
    serviceAccount = JSON.parse(typeof storedCredential === "string" ? storedCredential : "");
  } catch {
    throw new Error("Privileged Firestore identity is not configured correctly.");
  }
  if (
    serviceAccount.project_id !== getFirebaseProjectId(env) ||
    typeof serviceAccount.client_email !== "string" ||
    !serviceAccount.client_email.endsWith(".iam.gserviceaccount.com") ||
    typeof serviceAccount.private_key !== "string"
  ) {
    throw new Error("Privileged Firestore identity is invalid for this Firebase project.");
  }

  const issuedAt = now;
  const claims = {
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/datastore",
    aud: "https://oauth2.googleapis.com/token",
    iat: issuedAt,
    exp: issuedAt + 3600
  };
  const unsigned = base64UrlEncodeText(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." +
    base64UrlEncodeText(JSON.stringify(claims));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemPrivateKeyBytes(serviceAccount.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned)
  );
  const assertion = unsigned + "." + base64UrlEncodeBytes(new Uint8Array(signature));
  diagnosticStep = "token exchange";
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });
  const result = await response.json();
  if (!response.ok || typeof result.access_token !== "string") {
    firestoreAdminTokenCache = { token: "", expiresAt: 0 };
    throw new Error("Privileged Firestore identity could not obtain an access token.");
  }
  firestoreAdminTokenCache = {
    token: result.access_token,
    expiresAt: now + Math.min(Number(result.expires_in) || 3600, 3600)
  };
  return firestoreAdminTokenCache.token;
}

export async function commitFirestoreDocumentAndAudit(env, documentId, _firebaseToken, documentFields, documentMask, auditFields, {createOnly=false,collectionName="documents"}={}) {
  const safeDocumentId=String(documentId||"").replace(/[^a-zA-Z0-9_-]/g,"");
  const safeCollection=String(collectionName||"documents");
  if(!safeDocumentId)throw new Error("A valid document ID is required for the atomic lifecycle commit.");
  if(!/^[A-Za-z][A-Za-z0-9_-]{0,99}$/.test(safeCollection) || !["documents","communicationMediaAssets","communicationMediaItems","communicationSocialPosts","communicationOperations","socialMediaAccounts"].includes(safeCollection))throw new Error("The requested Firestore collection is not approved for gateway writes.");
  const firebaseToken = await getFirestoreAdminAccessToken(env);
  const base=`projects/${getFirebaseProjectId(env)}/databases/(default)/documents`;
  const auditId=`${Date.now()}-${crypto.randomUUID()}`;
  const documentWrite={
    update:{name:`${base}/${safeCollection}/${safeDocumentId}`,fields:documentFields},
    updateMask:{fieldPaths:documentMask}
  };
  if(createOnly)documentWrite.currentDocument={exists:false};
  const writes=[
    documentWrite,
    {update:{name:`${base}/audit/${auditId}`,fields:auditFields},currentDocument:{exists:false}}
  ];
  const response=await fetch(`https://firestore.googleapis.com/v1/projects/${getFirebaseProjectId(env)}/databases/(default)/documents:commit`,{
    method:"POST",
    headers:{"Authorization":`Bearer ${firebaseToken}`,"Content-Type":"application/json"},
    body:JSON.stringify({writes})
  });
  if(!response.ok){
    let googleError={};
    try{googleError=(await response.clone().json())?.error||{};}catch{}
    const googleStatus=String(googleError.status||"UNKNOWN").replace(/[\\r\\n]/g," ").slice(0,100);
    const googleMessage=String(googleError.message||"No Google error message returned").replace(/[\\r\\n]/g," ").slice(0,500);
    console.error("Firestore atomic document/audit commit failed", {httpStatus:response.status,googleStatus,googleMessage});
    const error=new Error(`Unable to atomically commit the document and its audit event (HTTP ${response.status}; ${googleStatus}: ${googleMessage}).`);
    error.googleStatus=googleStatus;
    error.googleMessage=googleMessage;
    error.httpStatus=response.status;
    throw error;
  }
  return response.json();
}


export async function issueIrpaDocumentTransaction(env,{type,year,fields,ownerUid,ownerEmail,department,portal,registrationNumber,fixtureDocumentId},{getProjectId=getFirebaseProjectId,getAdminToken=getFirestoreAdminAccessToken,fetchImpl=fetch}={}) {
  const project=getProjectId(env),token=await getAdminToken(env);
  const specId=String(type||"").replace(/[^A-Z0-9_]/g,"");
  if(!/^[A-Z][A-Z0-9_]{1,63}$/.test(specId)||!Number.isInteger(year)||year<2000||year>9999)throw new Error("Invalid IRPA document type or year.");
  const code={PROCUREMENT_REQUEST:"PRQ",REQUEST_FOR_QUOTATION:"RFQ",PURCHASE_ORDER:"PO",GOODS_SERVICES_RECEIVED_NOTE:"GRN",DELIVERY_NOTE:"DN",PAYMENT_VOUCHER:"PV",DONOR_INVOICE_FUND_REQUEST:"DFR",DONOR_INVOICE:"INV",CASH_RECEIPT:"CR",INVOICE:"INV",EXPENSE_CLAIM_TRAVEL_AUTHORISATION:"ETA",PETTY_CASH_IMPREST_VOUCHER:"PCV",PETTY_CASH_VOUCHER:"PCVCH",DONOR_FINANCIAL_REPORT:"DFRPT",STAFF_APPLICATION:"SA",DOCUMENT_REGISTER:"REG"}[specId];
  if(!code)throw new Error("Unsupported IRPA document type.");
  // Applicable invoice records share the public IRPA-INV reference namespace.
  // Keep the legacy supplier counter document ID so existing sequence history is preserved.
  const counterId=code==="INV"?"IRPA-INVOICE-"+year:"IRPA-"+specId+"-"+year;
  const counterName=`projects/${project}/databases/(default)/documents/documentSequences/${counterId}`;
  for(let attempt=0;attempt<6;attempt++){
    const begun=await fetchImpl(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents:beginTransaction`,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify({options:{readWrite:{}}})});
    if(!begun.ok)throw new Error("Unable to begin IRPA document issuance transaction.");
    const {transaction}=await begun.json();
    const read=await fetchImpl(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents:batchGet`,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify({documents:[counterName],transaction})});
    if(!read.ok)throw new Error("Unable to read the IRPA document sequence transactionally.");
    const rows=await read.json(),found=rows.find(x=>x.found)?.found;
    const next=Number(found?.fields?.lastSequence?.integerValue||0)+1;
    if(!Number.isSafeInteger(next)||next<1)throw new Error("Invalid IRPA document sequence counter.");
    const reference=`IRPA-${code}-${year}-${String(next).padStart(6,"0")}`;
    const documentId=fixtureDocumentId||("IRPA-"+crypto.randomUUID().replace(/-/g,"").slice(0,24).toUpperCase());
    const tokenBytes=crypto.getRandomValues(new Uint8Array(30));
    const verificationToken=btoa(String.fromCharCode(...tokenBytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/g,"");
    const tokenDigest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verificationToken));
    const verificationTokenHash=Array.from(new Uint8Array(tokenDigest),b=>b.toString(16).padStart(2,"0")).join("");
    const issuedAt=new Date().toISOString();
    const record={...fields,documentId,reference,documentType:specId,documentTypeCode:code,sequence:next,sequenceYear:year,ownerUid,ownerEmail:ownerEmail||null,department:department||null,portal,registrationNumber:registrationNumber||null,fixture:Boolean(fixtureDocumentId),verificationTokenHash,issuedAt,status:"WORKING",issuanceStatus:"PENDING_PDF",approvalStatus:"PENDING",createdAt:issuedAt,updatedAt:issuedAt};
    const auditId=Date.now()+"-"+crypto.randomUUID();
    const audit={action:"IRPA_DOCUMENT_ISSUED",collection:"documents",recordId:documentId,details:{documentType:specId,reference,sequence:next,year},actorUid:ownerUid,actorEmail:ownerEmail||null,createdAt:issuedAt};
    const fs=(value)=>{if(value===null||value===undefined)return{nullValue:null};if(typeof value==="boolean")return{booleanValue:value};if(typeof value==="number"&&Number.isInteger(value))return{integerValue:String(value)};if(typeof value==="number")return{doubleValue:value};if(Array.isArray(value))return{arrayValue:{values:value.map(fs)}};if(typeof value==="object")return{mapValue:{fields:Object.fromEntries(Object.entries(value).map(([k,v])=>[k,fs(v)]))}};return{stringValue:String(value)}};
    const fieldsToFs=value=>Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).map(([k,v])=>[k,fs(v)]));
    const counterWrite={update:{name:counterName,fields:{documentType:{stringValue:code==="INV"?"INVOICE_SEQUENCE":specId},year:{integerValue:String(year)},lastSequence:{integerValue:String(next)},updatedAt:{timestampValue:issuedAt}}}};
    counterWrite.currentDocument=found?{updateTime:found.updateTime}:{exists:false};
    const writes=[counterWrite,{update:{name:`projects/${project}/databases/(default)/documents/documents/${documentId}`,fields:fieldsToFs(record)},currentDocument:{exists:false}},{update:{name:`projects/${project}/databases/(default)/documents/audit/${auditId}`,fields:fieldsToFs(audit)},currentDocument:{exists:false}}];
    const committed=await fetchImpl(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents:commit`,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify({transaction,writes})});
    if(committed.ok)return{...record,verificationToken,amountInWords:fields.amountInWords||null};
    const failure=await committed.json().catch(()=>({}));
    if(committed.status!==409&&failure?.error?.status!=="ABORTED")throw new Error("Atomic IRPA document issuance failed: "+String(failure?.error?.message||committed.status).slice(0,240));
  }
  throw new Error("IRPA document issuance contention exceeded retry limit.");
}

export async function findIrpaDocumentByReference(env,reference,{getProjectId=getFirebaseProjectId,getAdminToken=getFirestoreAdminAccessToken,fetchImpl=fetch}={}) {
  const value=String(reference||"").trim();
  if(!/^IRPA-[A-Z0-9_]+-\d{4}-\d{6}$/.test(value))return null;
  const project=getProjectId(env),token=await getAdminToken(env);
  const response=await fetchImpl(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents:runQuery`,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify({structuredQuery:{from:[{collectionId:"documents"}],where:{fieldFilter:{field:{fieldPath:"reference"},op:"EQUAL",value:{stringValue:value}}},limit:1}})});
  if(!response.ok)throw new Error("Unable to validate the linked IRPA document reference.");
  const rows=await response.json(),raw=rows.find(x=>x.document)?.document;
  return raw?firestoreDocumentToPlain(raw):null;
}

export async function verifyIrpaDocumentToken(env,tokenValue,{getProjectId=getFirebaseProjectId,getAdminToken=getFirestoreAdminAccessToken,fetchImpl=fetch}={}) {
  const token=String(tokenValue||"").trim();
  if(!/^[A-Za-z0-9_-]{40}$/.test(token))return null;
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
  const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
  const project=getProjectId(env),adminToken=await getAdminToken(env);
  const response=await fetchImpl(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents:runQuery`,{method:"POST",headers:{Authorization:`Bearer ${adminToken}`,"Content-Type":"application/json"},body:JSON.stringify({structuredQuery:{from:[{collectionId:"documents"}],where:{fieldFilter:{field:{fieldPath:"verificationTokenHash"},op:"EQUAL",value:{stringValue:hash}}},limit:1}})});
  if(!response.ok)throw new Error("Unable to verify the IRPA document token.");
  const rows=await response.json(),raw=rows.find(x=>x.document)?.document;
  if(!raw)return null;
  const data=firestoreDocumentToPlain(raw)||{};
  const lifecycleStatus=String(data.status||"WORKING"),issuanceStatus=String(data.issuanceStatus||"ISSUED");
  const revoked=["VOID","REVOKED","CANCELLED"].includes(lifecycleStatus)||issuanceStatus==="VOID";
  const amount=Number.isFinite(Number(data.amount))?Number(data.amount):null;
  const valid=issuanceStatus==="ISSUED"&&!revoked;
  const documentType=String(data.documentType||"");
  const documentSpec=IRPA_DOCUMENT_TYPES[documentType];
  // Report only fields defined for this document type and actually stored on
  // the issued record; never invent missing travel or approval information.
  const documentDetails=Object.fromEntries((documentSpec?.fields||[])
    .filter(key=>Object.prototype.hasOwnProperty.call(data,key))
    .map(key=>[key,data[key]])
    .filter(([,value])=>value!==null&&value!==undefined&&value!==""));
  const approvalStatus=revoked?"VOID":String(data.approvalStatus||"PENDING").toUpperCase();
  const approvedBy=typeof documentDetails.approvedBy==="string"?documentDetails.approvedBy:null;
  return{
    valid,
    organizationName:"Improvement of Rangeland in Pastoral Areas (IRPA)",
    authenticityStatus:valid?"VALID":(revoked?"VOID":"NOT ISSUED"),
    reference:data.reference||null,
    documentType,
    documentTypeLabel:documentSpec?.label||documentType||null,
    issuedAt:data.issuedAt||null,
    amount,
    currency:amount===null?null:(data.currency||null),
    status:approvalStatus,
    approvalDetails:{status:approvalStatus,approvedAt:data.approvedAt||null,approvedBy},
    documentDetails
  };
}

async function recordDocumentLifecycleFailure(env, claims, documentId, action, details = {}) {
  const firebaseToken = await getFirestoreAdminAccessToken(env);
  const base = `projects/${getFirebaseProjectId(env)}/databases/(default)/documents`;
  const auditId = `lifecycle-failure-${Date.now()}-${crypto.randomUUID().slice(0, 12)}`;
  const auditFields = {
    action: {stringValue: `DOCUMENT_LIFECYCLE_${action}_FAILED`},
    collection: {stringValue: "documents"},
    recordId: {stringValue: String(documentId || "")},
    actorUid: {stringValue: String(claims?.user_id || "")},
    actorEmail: claims?.email ? {stringValue: String(claims.email)} : {nullValue: null},
    details: {mapValue: {fields: Object.fromEntries(Object.entries(details).map(([key, value]) => [key, value == null ? {nullValue: null} : {stringValue: String(value).slice(0, 1000)}]))}},
    createdAt: {timestampValue: new Date().toISOString()}
  };
  const response = await fetch(`https://firestore.googleapis.com/v1/${base}/audit?documentId=${encodeURIComponent(auditId)}`, {
    method: "POST",
    headers: {"Authorization": `Bearer ${firebaseToken}`, "Content-Type": "application/json"},
    body: JSON.stringify({fields: auditFields})
  });
  if (!response.ok) throw new Error(`Unable to persist the document lifecycle failure audit event (HTTP ${response.status}).`);
  return {auditId};
}

async function updateFirestoreDocument(env, path, firebaseToken, fields, updateMask) {
  const url = new URL(`https://firestore.googleapis.com/v1/projects/${getFirebaseProjectId(env)}/databases/(default)/documents/${path}`);
  for (const fieldPath of updateMask || Object.keys(fields)) url.searchParams.append("updateMask.fieldPaths", fieldPath);
  const response = await fetch(url.toString(), {
    method:"PATCH",
    headers:{"Authorization":`Bearer ${firebaseToken}`,"Content-Type":"application/json"},
    body:JSON.stringify({fields})
  });
  if (!response.ok) {
    let googleError = {};
    try {
      const body = await response.clone().json();
      googleError = body?.error || {};
    } catch {}
    const googleStatus = String(googleError.status || "UNKNOWN").replace(/[\\r\\n]/g, " ").slice(0, 100);
    const googleMessage = String(googleError.message || "No Google error message returned").replace(/[\\r\\n]/g, " ").slice(0, 500);
    throw new Error(`Firestore PATCH ${path} failed: HTTP ${response.status} ${googleStatus} ${googleMessage}`);
  }
  return response.json();
}

async function getFirestoreDocument(env, path, firebaseToken) {
  const response = await fetch(`https://firestore.googleapis.com/v1/projects/${getFirebaseProjectId(env)}/databases/(default)/documents/${path}`, {
    headers: { Authorization: `Bearer ${firebaseToken}` }
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    let googleError = {};
    try {
      const body = await response.clone().json();
      googleError = body?.error || {};
    } catch {}
    const googleStatus = String(googleError.status || "UNKNOWN").replace(/[\\r\\n]/g, " ").slice(0, 100);
    const googleMessage = String(googleError.message || "No Google error message returned").replace(/[\\r\\n]/g, " ").slice(0, 500);
    throw new Error(`Firestore GET ${path} failed: HTTP ${response.status} ${googleStatus} ${googleMessage}`);
  }
  return response.json();
}

async function listFirestoreCollectionDocuments(env, collectionName, firebaseToken) {
  const rows = [];
  let pageToken = "";
  let pages = 0;
  do {
    const url = new URL(`https://firestore.googleapis.com/v1/projects/${getFirebaseProjectId(env)}/databases/(default)/documents/${encodeURIComponent(collectionName)}`);
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const response = await fetch(url.toString(), { headers: { Authorization: `Bearer ${firebaseToken}` } });
    if (!response.ok) {
      const error = new Error(`Unable to retrieve Firestore collection ${collectionName}.`);
      error.status = response.status;
      error.code = "FIRESTORE_COLLECTION_LIST_FAILED";
      throw error;
    }
    const payload = await response.json();
    for (const document of payload.documents || []) {
      const id = String(document.name || "").split("/").pop();
      if (id) rows.push({ ...(firestoreDocumentToPlain(document) || {}), id });
    }
    pageToken = payload.nextPageToken || "";
    pages += 1;
    if (pages > 500) throw new Error("Firestore collection pagination safety limit exceeded.");
  } while (pageToken);
  return rows;
}

function firestoreMapArray(field) {
  if (!Array.isArray(field?.arrayValue?.values)) return [];
  return field.arrayValue.values.map(v => {
    const m = v?.mapValue?.fields || {};
    const value = key => {
      const x = m[key];
      if (x?.stringValue !== undefined) return x.stringValue;
      if (x?.booleanValue !== undefined) return x.booleanValue;
      if (x?.integerValue !== undefined) return Number(x.integerValue);
      return null;
    };
    return {
      uid:value("uid"),
      email:value("email"),
      name:value("name"),
      role:value("role"),
      accessOnly:Boolean(value("accessOnly"))
    };
  });
}

function firestoreStringArray(field) {
  return field?.arrayValue?.values?.map(v => v.stringValue).filter(Boolean) || [];
}

async function encryptText(plaintext, secret) {
  const key = await crypto.subtle.importKey("raw", base64Bytes(secret), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext)));
  return JSON.stringify({
    iv: uint8ToBase64(iv),
    ciphertext: uint8ToBase64(ciphertext)
  });
}

async function decryptText(record, secret) {
  const parsed = typeof record === "string" ? JSON.parse(record) : record;
  const key = await crypto.subtle.importKey("raw", base64Bytes(secret), "AES-GCM", false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64Bytes(parsed.iv) }, key, base64Bytes(parsed.ciphertext));
  return new TextDecoder().decode(plaintext);
}

function buildMultipartBody(boundary, metadata, bytes, contentType) {
  const encoder = new TextEncoder();
  const head = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`
  );
  const tail = encoder.encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);
  return body;
}

function cleanName(value) {
  return String(value).trim().replace(/[\\/:*?"<>|]/g, "-").slice(0, 160) || "Document";
}

function cleanId(value) {
  return String(value).replace(/[^a-zA-Z0-9_-]/g, "");
}

function randomBase64Url(size) {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return uint8ToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Hex(value) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, "0")).join("");
}

function base64UrlDecode(value) {
  return new TextDecoder().decode(base64UrlBytes(value));
}

function base64UrlBytes(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(normalized), c => c.charCodeAt(0));
}

function base64Bytes(value) {
  return Uint8Array.from(atob(String(value)), c => c.charCodeAt(0));
}

function uint8ToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function parseDescription(value) {
  try { return JSON.parse(value || "{}"); } catch { return {}; }
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...headers
    }
  });
}

function html(message, status = 200) {
  return new Response(`<!doctype html><html><head><meta charset="utf-8"><title>IRPA Google Drive</title></head><body><h2>${escapeHtml(message)}</h2></body></html>`, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" }
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Staging origins https://irpa-dbg-staging-a73ec.web.app and https://irpa-dbg-staging-a73ec.firebaseapp.com are intentionally excluded from this production CORS allowlist.
function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  const allowed = origin === "https://irpa-digital-board-governance-frontend.irpa-governance.workers.dev" || origin === "https://irpa.or.tz" || origin === "https://www.irpa.or.tz" || origin === "https://irpa-digital-board-governance.web.app" || origin === "https://irpa-digital-board-governance.firebaseapp.com";
  return {
    "Access-Control-Allow-Origin": allowed ? origin : "https://irpa.or.tz",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-IRPA-Invitation-Version, x-signing-token, x-irpa-stamp-ink-mode, x-irpa-stamp-ink-color, x-irpa-access-session, X-Payment-Session",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Expose-Headers": "x-irpa-stamp-enabled, x-irpa-stamp-sha256, x-document-sha256",
    "Vary": "Origin"
  };
}

export { EsignRecordDurableObject, ExternalFormDeliveryDurableObject, PaymentSheetProcessingDurableObject };
