import test from "node:test";
import assert from "node:assert/strict";
import {
 requiresExecutiveDirectorAuthorisation,validateSelectedAuthoriser,
 revalidateSelectedAuthoriser,buildRequestTrackingRecord,canWithdrawRequest,
 resolveRequesterChosenAppealAuthority,nextSuccessionOfficer,resolveFinalRequestDestination
} from "../src/requestAuthorisationPolicy.mjs";

const officers=[
 {uid:"ed",appointmentTitle:"Executive Director",seniorityRank:1},
 {uid:"dio",appointmentTitle:"Director of Internal Oversight",seniorityRank:2},
 {uid:"dfa",appointmentTitle:"Director of Finance and Administration",seniorityRank:3},
 {uid:"bs",appointmentTitle:"Board Secretary",seniorityRank:0},
 {uid:"staff",appointmentTitle:"Programme Officer",seniorityRank:4}
];

test("Tier 1 and Tier 2 require ED-office authorisation; Tier 3 does not",()=>{
 assert.equal(requiresExecutiveDirectorAuthorisation(1),true);
 assert.equal(requiresExecutiveDirectorAuthorisation(2),true);
 assert.equal(requiresExecutiveDirectorAuthorisation(3),false);
 assert.throws(()=>requiresExecutiveDirectorAuthorisation(4),{code:"INVALID_REQUEST_TIER"});
});

test("ED-originated requests use an explicitly selected eligible officer and never self-select",()=>{
 const selected=validateSelectedAuthoriser({selectedUid:"dio",requesterUid:"ed",eligibleCandidates:officers});
 assert.equal(selected.uid,"dio");
 assert.notEqual(selected.uid,"ed");
 assert.equal(validateSelectedAuthoriser({selectedUid:"dfa",requesterUid:"ed",eligibleCandidates:officers}).uid,"dfa");
 assert.throws(()=>validateSelectedAuthoriser({selectedUid:"ed",requesterUid:"ed",eligibleCandidates:officers}),{code:"SELF_SELECTION_BLOCKED"});
 assert.throws(()=>validateSelectedAuthoriser({selectedUid:"bs",requesterUid:"ed",eligibleCandidates:officers}),{code:"AUTHORISER_UNAVAILABLE"});
});

test("authoriser selection rejects self-selection, unavailable officers and Board Secretary",()=>{
 assert.throws(()=>validateSelectedAuthoriser({selectedUid:"ed",requesterUid:"ed",eligibleCandidates:officers}),{code:"SELF_SELECTION_BLOCKED"});
 assert.throws(()=>validateSelectedAuthoriser({selectedUid:"bs",requesterUid:"staff",eligibleCandidates:officers}),{code:"AUTHORISER_UNAVAILABLE"});
 assert.throws(()=>validateSelectedAuthoriser({selectedUid:"gone",requesterUid:"staff",eligibleCandidates:officers}),{code:"AUTHORISER_UNAVAILABLE"});
 assert.equal(validateSelectedAuthoriser({selectedUid:"dio",requesterUid:"staff",eligibleCandidates:officers}).uid,"dio");
});

test("approver eligibility is revalidated at decision time using the shared Employee Register resolver",async()=>{
 let calls=0;
 const selected=await revalidateSelectedAuthoriser({
  requesterUid:"requester",selectedUid:"dio",
  deps:{assertApproverEligible:async args=>{calls++;assert.equal(args.requesterId,"requester");assert.equal(args.approverId,"dio");return {uid:"dio"};}}
 });
 assert.equal(selected.uid,"dio");assert.equal(calls,1);
 await assert.rejects(()=>revalidateSelectedAuthoriser({requesterUid:"requester",selectedUid:"dio",deps:{assertApproverEligible:async()=>null}}),{code:"AUTHORISER_CHANGED"});
});

test("request tracking stores ED office, status, authoriser and fourteen-day withdrawal window",()=>{
 const submittedAt=new Date("2026-12-01T10:00:00Z");
 const approver=validateSelectedAuthoriser({selectedUid:"dio",requesterUid:"staff",eligibleCandidates:officers});
 const tier2=buildRequestTrackingRecord({id:"REQ-1",requesterUid:"staff",tier:2,submittedAt,selectedAuthoriser:approver,finalDestination:"Finance"});
 assert.equal(tier2.status,"PENDING_AUTHORISATION");
 assert.equal(tier2.authorisingOffice,"Office of the Executive Director");
 assert.equal(tier2.selectedAuthoriser,"dio");
 assert.equal(tier2.finalDestination,null);
 assert.equal(tier2.withdrawAvailableAt,"2026-12-15T10:00:00.000Z");
 const tier3=buildRequestTrackingRecord({id:"REQ-3",requesterUid:"staff",tier:3,submittedAt,finalDestination:"Programme"});
 assert.equal(tier3.approvalRequired,false);
 assert.equal(tier3.status,"READY_FOR_DESTINATION");
});

test("request withdrawal is unavailable before two weeks and allowed from the two-week point",()=>{
 const record={submittedAt:"2026-12-01T00:00:00Z",status:"PENDING_AUTHORISATION"};
 assert.equal(canWithdrawRequest(record,"2026-12-14T23:59:59Z"),false);
 assert.equal(canWithdrawRequest(record,"2026-12-15T00:00:00Z"),true);
 assert.equal(canWithdrawRequest({...record,status:"COMPLETED"},"2027-01-01T00:00:00Z"),false);
});

test("emergency appeal authority is chosen by requester but revalidated against eligible current officers",()=>{
 assert.equal(resolveRequesterChosenAppealAuthority({chosenUid:"dfa",requesterUid:"staff",eligibleCandidates:officers}).uid,"dfa");
 assert.throws(()=>resolveRequesterChosenAppealAuthority({chosenUid:"bs",requesterUid:"staff",eligibleCandidates:officers}),{code:"APPEAL_AUTHORITY_UNAVAILABLE"});
 assert.throws(()=>resolveRequesterChosenAppealAuthority({chosenUid:"staff",requesterUid:"staff",eligibleCandidates:officers}),{code:"APPEAL_SELF_AUTHORITY_BLOCKED"});
});

test("succession escalates to the next available legitimate officer",()=>{
 const next=nextSuccessionOfficer({orderedOfficers:officers,currentUid:"dio",requesterUid:"staff"});
 assert.equal(next.uid,"dfa");
});

test("final destination is withheld until required authorisations are complete",()=>{
 const record=buildRequestTrackingRecord({id:"REQ-1",requesterUid:"staff",tier:1,submittedAt:"2026-12-01T00:00:00Z",selectedAuthoriser:{uid:"dio"}});
 assert.throws(()=>resolveFinalRequestDestination({record,allAuthorisationsComplete:false,destination:"Finance"}),{code:"AUTHORISATION_INCOMPLETE"});
 assert.equal(resolveFinalRequestDestination({record,allAuthorisationsComplete:true,destination:"Finance"}).finalDestination,"Finance");
});

test("succession does not wrap to a more senior officer after the ordered list is exhausted",()=>{
 const orderedOfficers=[
  {uid:"ed",appointmentTitle:"Executive Director",seniorityRank:1},
  {uid:"dio",appointmentTitle:"Director of Internal Oversight",seniorityRank:2},
  {uid:"dfa",appointmentTitle:"Director of Finance and Administration",seniorityRank:3},
  {uid:"board-secretary",appointmentTitle:"Board Secretary",seniorityRank:4},
  {uid:"staff",appointmentTitle:"Programme Officer",seniorityRank:5}
 ];
 assert.equal(nextSuccessionOfficer({orderedOfficers,currentUid:"dfa",requesterUid:"staff"}),null);
});

test("succession starts at the first eligible officer when no current office is recorded",()=>{
 const orderedOfficers=[
  {uid:"ed",appointmentTitle:"Executive Director",seniorityRank:1},
  {uid:"dio",appointmentTitle:"Director of Internal Oversight",seniorityRank:2},
  {uid:"board-secretary",appointmentTitle:"Board Secretary",seniorityRank:3}
 ];
 assert.equal(nextSuccessionOfficer({orderedOfficers,currentUid:"missing",requesterUid:"staff"})?.uid,"ed");
});
