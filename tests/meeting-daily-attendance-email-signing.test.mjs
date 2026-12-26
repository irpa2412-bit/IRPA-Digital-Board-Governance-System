import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const service=readFileSync("drive-gateway/src/meetingServices.mjs","utf8");
const room=readFileSync("src/pages/MeetingRoom.jsx","utf8");
const helper=readFileSync("src/firebase/meetingAttendanceSigning.js","utf8");
const records=readFileSync("src/firebase/meetingRecords.js","utf8");
const index=readFileSync("drive-gateway/src/index.js","utf8");

test("Meeting Portal compiles daily categorical attendance and defaults missing attendance to N/A",()=>{
 assert.match(room,/getDailyMeetingAttendance/);
 assert.match(room,/dailyAttendanceDate/);
 assert.match(room,/N\/A — Not Attended/);
 assert.match(room,/BOARD_MEMBERS/);
 assert.match(room,/EMPLOYEES_AND_MANAGEMENT/);
 assert.match(service,/attendanceStatus:"N\/A"/);
 assert.match(service,/registrationCategory:"BOARD_MEMBER"/);
 assert.match(service,/email:lower\(p\.participantEmail\|\|p\.email\|\|p\.invitedEmail\)/);
 assert.match(service,/occupation:clean\(p\.occupation\|\|p\.capacity\|\|p\.profession/);
 assert.match(service,/UNMATCHED_BOARD_REGISTRATION/);
 assert.match(service,/Not registered for this meeting/);
});

test("daily attendance resolves visible participant names from active member and employee registers by UID",()=>{
 const start=service.indexOf('if(pathname==="/api/meeting-attendance/daily/register")');
 const end=service.indexOf('if(pathname==="/api/meeting-attendance/daily/mark")',start);
 const route=service.slice(start,end);
 assert.match(route,/listCollection\(ctx,env,token,"employees"\)/);
 assert.match(route,/registerByUid\.get\(uid\)/);
 assert.match(route,/registeredName\(registerRecord\)/);
 assert.match(route,/nameResolved:Boolean\(name\)/);
 assert.match(route,/NAME NOT FOUND — VERIFY REGISTER/);
 assert.match(route,/nameSource:/);
});

test("only the meeting host owns the attendance document and dispatches signing",()=>{
 assert.match(room,/isMeetingHost/);
 assert.match(room,/disabled=!isMeetingHost/);
 assert.match(service,/ownerUid!==uid/);
 assert.match(service,/!hostUid\|\|hostUid!==uid/);
 assert.match(service,/meetingHostUid/);
});

test("daily PDF places signature fields in the final column only for Present participants",()=>{
 assert.match(helper,/resolve the registered full name/);
 assert.match(helper,/NAME NOT FOUND/);
 assert.match(helper,/Signature placement/);
 assert.match(helper,/CATEGORY SHEET:/);
 assert.match(helper,/BOARD_MEMBER/);
 assert.match(helper,/BOARD_COMMITTEE_MEMBER/);
 assert.match(helper,/UNMATCHED_BOARD_REGISTRATION/);
 assert.match(helper,/status==="Present"/);
 assert.match(helper,/type:"Signature"/);
 assert.match(helper,/signerUid:uid/);
 assert.match(helper,/GOVERNANCE_FIELD_TYPES/);
 assert.match(helper,/Email address/);
 assert.match(helper,/Occupation \/ position/);
 assert.match(helper,/clean\(row\.department\)/);
 assert.match(helper,/clean\(row\.institution\)/);
 assert.match(helper,/roleAssignmentIndex:0/);
 assert.match(helper,/roleAssignments:\[\{role,title,capacity,occupation\}\]/);
 assert.match(helper,/ownerSigningEnabled/);
 assert.match(helper,/gatewaySignerMap/);
 assert.match(service,/gatewaySignerMap/);
 assert.match(service,/mappingValid/);
 assert.match(service,/gatewayAuditChainValid:true/);
 assert.match(helper,/attendanceStatus/);
});

test("dispatch button creates the existing Signature Portal email-link envelope and sends only after host action",()=>{
 assert.match(helper,/createSignatureEnvelope/);
 assert.match(helper,/startSignatureWorkflow/);
 assert.match(helper,/resumeDailyAttendanceSigning/);
 assert.match(helper,/signingMode:"Parallel"/);
 const prepare=helper.indexOf('phase:"PREPARE"');
 const start=helper.indexOf("startSignatureWorkflow(envelope)");
 const sent=helper.indexOf('phase:"SENT"');
 assert.ok(prepare>0&&start>prepare&&sent>start,"prepare must be persisted before starting the email-link workflow, and sent status reconciled after start");
 assert.doesNotMatch(helper,/signatureImage|typedName|meeting-attendance\/sign/);
 assert.match(room,/Dispatch Signing Requests/);
});


test("daily attendance owner tokens enter the authenticated Gateway signing route in both resume and dispatch paths",()=>{
 const resumeStart=helper.indexOf("export async function resumeDailyAttendanceSigning(");
 const dispatchStart=helper.indexOf("export async function dispatchDailyAttendanceSigning(");
 assert.ok(resumeStart>=0&&dispatchStart>resumeStart,"both owner-first attendance signing paths must remain present");
 const resume=helper.slice(resumeStart,dispatchStart);
 const dispatch=helper.slice(dispatchStart);
 const gatewayOwnerRedirect='window.location.assign("/?gatewayToken="+encodeURIComponent(started.ownerSigningToken))';
 assert.ok(resume.includes(gatewayOwnerRedirect),"resumed attendance signing must enter GatewaySigningPortal");
 assert.ok(dispatch.includes(gatewayOwnerRedirect),"initial attendance dispatch must enter GatewaySigningPortal");
 assert.doesNotMatch(resume,/emailSignToken/,"authenticated owner token must not enter the external guest route");
 assert.doesNotMatch(dispatch,/emailSignToken/,"authenticated owner token must not enter the external guest route");
});

test("daily Board quorum uses signed Signature Portal envelope recipients rather than a local signature pad",()=>{
 assert.match(service,/meetingDailyAttendance/);
 assert.match(service,/meetingAttendanceDispatches/);
 assert.match(service,/getGatewayEnvelopeStatus/);
 assert.match(service,/auditChainValid===true/);
 assert.match(index,/getEnvelopeStatus as getGatewayEnvelopeStatus/);
 assert.match(index,/getGatewayEnvelopeStatus: async \(ownerUid/);
 assert.match(service,/dailySignerByUid/);
 assert.match(service,/Math\.ceil\(denominator\/3\)/);
 assert.match(records,/\/api\/meeting-attendance\/daily\/dispatch/);
 assert.doesNotMatch(service,/\/api\/meeting-attendance\/sign/);
});

test("Meeting Portal offers confidential attendance signing with acknowledgement before dispatch",()=>{
 assert.match(room,/Confidential attendance document/);
 assert.match(room,/I acknowledge and accept this confidentiality declaration for this attendance document/);
 assert.match(room,/confidentialDocument:dailyAttendanceConfidential,confidentialityAcknowledged:dailyAttendanceConfidentialAcknowledged/);
 assert.match(helper,/confidentialDocument===true&&!confidentialityAcknowledged/);
 assert.match(helper,/classification:confidentialDocument===true\?"Confidential"/);
 assert.match(helper,/confidentialityDeclaration:confidentialDocument===true\?\{accepted:true/);
});
