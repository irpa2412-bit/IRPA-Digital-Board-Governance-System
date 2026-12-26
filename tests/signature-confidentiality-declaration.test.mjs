import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const page=fs.readFileSync("src/pages/SignaturePlatform.jsx","utf8");
const client=fs.readFileSync("src/firebase/signaturePlatform.js","utf8");
const gateway=fs.readFileSync("drive-gateway/src/index.js","utf8");

test("Signature Portal exposes an optional confidential-document choice beside envelope actions",()=>{
 assert.match(page,/aria-label="Confidential document signing option"/);
 assert.match(page,/>Confidential document<\/label>/);
 assert.match(page,/Confidentiality declaration/);
 assert.match(page,/I acknowledge and accept this confidentiality declaration/);
});

test("confidential selection and acknowledgement persist in the signing draft",()=>{
 assert.match(page,/confidentialDocument:confidentialityRequired,confidentialityDeclaration/);
 assert.match(page,/setConfidentialDocument\(e\.confidentialDocument===true\)/);
 assert.match(client,/confidentialDocument:confidentialDocument===true/);
 assert.match(client,/confidentialityDeclaration:confidentialityDeclaration&&typeof confidentialityDeclaration==="object"/);
});

test("source documents already classified Confidential are not drafted before the owner can acknowledge",()=>{
 assert.match(page,/const confidentialSource=String\(source\.classification\|\|source\.accessLevel\|\|""\)\.trim\(\)\.toLowerCase\(\)==="confidential"/);
 assert.match(page,/const saved=confidentialSource\?null:await saveSignatureWorkflowDraft/);
 assert.match(page,/setConfidentialityAcknowledged\(false\)/);
 assert.match(page,/setConfidentialDocument\(String\(initialDocument\.classification\|\|initialDocument\.accessLevel\|\|initialDocument\.documentClassification\|\|""\)/);
});

test("confidential drafts fail closed unless the authenticated owner accepted the current declaration",()=>{
 assert.match(page,/if\(confidentialityRequired&&!confidentialityAcknowledged\)throw new Error/);
 assert.match(gateway,/confidentialRequired=draft\.confidentialDocument===true\|\|sourceClassification==="confidential"/);
 assert.match(gateway,/declaration\.accepted!==true/);
 assert.match(gateway,/declaration\.actorUid!==uid/);
 assert.match(gateway,/IRPA-CONFIDENTIAL-SIGNING-1\.0/);
 assert.match(gateway,/confidentialityDeclarationAccepted:confidentialRequired/);
 assert.match(gateway,/confidentialityDeclaration:confidentialRequired\?\{accepted:true,version:declaration\.version,text:declaration\.text,acceptedAt:now,actorUid:uid\}:null/);
 assert.match(gateway,/documentClassification:confidentialRequired\?"Confidential"/);
});

test("ordinary non-confidential signing keeps its existing path and does not require the declaration",()=>{
 assert.match(gateway,/if\(confidentialRequired&&\(/);
 assert.match(page,/confidentialityRequired\?\{accepted:true/);
 assert.match(page,/finalizeSignatureWorkflowDraft\(\{[\s\S]*?confidentialDocument:confidentialityRequired,confidentialityDeclaration\}\)/);
 assert.match(client,/confidentialDocument:confidentialDocument===true/);
});

test("Meeting Portal attendance dispatch exposes and enforces the same confidential declaration",()=>{
 const meeting=fs.readFileSync("src/pages/MeetingRoom.jsx","utf8");
 const attendance=fs.readFileSync("src/firebase/meetingAttendanceSigning.js","utf8");
 assert.match(meeting,/Confidential attendance document/);
 assert.match(meeting,/I acknowledge and accept this confidentiality declaration for this attendance document/);
 assert.match(meeting,/confidentialDocument:dailyAttendanceConfidential,confidentialityAcknowledged:dailyAttendanceConfidentialAcknowledged/);
 assert.match(attendance,/confidentialDocument===true&&!confidentialityAcknowledged/);
 assert.match(attendance,/classification:confidentialDocument===true\?"Confidential"/);
 assert.match(attendance,/confidentialityDeclaration:confidentialDocument===true\?\{accepted:true/);
});

test("direct attendance signing forwards its declaration through the common Gateway draft validator",()=>{
 assert.match(client,/export async function createSignatureEnvelope\(\{[\s\S]*?confidentialDocument=false,confidentialityDeclaration=null/);
 assert.match(client,/signingMode,recipients:orderedRecipients,fields,ownerSigningEnabled,confidentialDocument,confidentialityDeclaration/);
});
