import {auth} from "./config";
import {getGoogleDriveGatewayUrl} from "./gatewayUrl";
import {ref,uploadBytes,ensureDocumentArchiveFolder} from "./signatureStorage";
import {submitProcurementPoApproval,initiateProcurementPo,getProcurementPoApprovers,getProcurementPoTasks} from "./financialApproval";

export const PROCUREMENT_STAGES=[
  "Pending Procurement Authorization","Quotations Required","Procurement Review","Pending Authorization",
  "PO Generation","Delivery Note Required","Delivery Note Verification","Invoice Required",
  "Invoice Verification","Finance Handoff","Sent to Finance","Payment Completed"
];
export const PROCUREMENT_GOODS_SERVICES=[
 "Office Supplies & Stationery","ICT Equipment & Services","Furniture & Office Equipment","Vehicles & Transport Services",
 "Vehicle Maintenance & Spare Parts","Fuel & Lubricants","Construction & Civil Works","Building Maintenance & Repairs",
 "Water Infrastructure & Borehole Services","Solar Energy & Electrical Services","Livestock & Veterinary Supplies",
 "Animal Health Services","Livestock Equipment & Infrastructure","Agricultural Inputs & Fodder",
 "Rangeland Restoration & Environmental Services","Tree Seedlings & Nursery Supplies","Research & Consultancy Services",
 "Training & Capacity Development","Travel & Accommodation Services","Communication & Media Services",
 "Printing & Branding Services","Security Services","Cleaning & Sanitation Services","Professional & Legal Services",
 "Insurance Services","Financial & Audit Services","Events & Conference Services","Food & Catering Services",
 "Logistics & Freight Services","Others"
];
export const PROCUREMENT_DEPARTMENTS=[
 "Executive Office","Internal Oversight","Governance","Livestock Development",
 "Environment & Sustainable Rangeland Management","Finance & Administration","Human Resources",
 "Outreach","Community Development","Field Department","Operations"
];
export const PROCUREMENT_UNITS_BY_DEPARTMENT={
 "Governance":["Governance Unit","Board Governance Unit"],
 "Executive Office":["Executive Director's Office","Management Coordination Unit"],
 "Internal Oversight":["Internal Oversight Unit","Compliance & Assurance Unit"],
 "Livestock Development":["Livestock Production Unit","Veterinary Services Unit","Breeding & Genetics Unit","Livestock Infrastructure Unit"],
 "Environment & Sustainable Rangeland Management":["Rangeland Management Unit","Rangeland Restoration Unit","Invasive Species Control Unit","Climate Change & Resilience Unit","Environmental Conservation & Education Unit"],
 "Finance & Administration":["Finance Unit","Accounting Unit","Administration Unit","Procurement Unit"],
 "Human Resources":["Human Resources & Staff Welfare Unit","Training & Capacity Development Unit","Personnel & Records Unit"],
 "Outreach":["Communications & Outreach Unit","Partnerships & Resource Mobilization Unit","ICT & Digital Engagement Unit"],
 "Community Development":["Community Mobilization Unit","Women & Youth Empowerment Unit","Gender & Social Inclusion Unit"],
 "Field Department":["Field Implementation Unit","Monitoring, Evaluation, Accountability & Learning Unit","Community-Based Monitoring Unit"],
 "Operations":["Logistics & Transport Unit","Infrastructure & Facilities Unit","General Operations Unit"]
};
export const PROCUREMENT_METHODS=[
 {value:"Request for Quotations",label:"Request for Quotations",entryLabel:"Quotations",minEntries:3,maxEntries:3,defaultEntries:3},
 {value:"Competitive Tender",label:"Competitive Tender",entryLabel:"Tender / Bid Documents",minEntries:1,maxEntries:10,defaultEntries:3},
 {value:"Direct Procurement",label:"Direct Procurement",entryLabel:"Supplier Quotation / Justification",minEntries:1,maxEntries:1,defaultEntries:1},
 {value:"Framework Contract",label:"Framework Contract",entryLabel:"Framework Call-off / Quotation",minEntries:1,maxEntries:1,defaultEntries:1}
];
export function procurementMethodConfig(method){return PROCUREMENT_METHODS.find(x=>x.value===method)||PROCUREMENT_METHODS[0]}
const TEAM_ROLES=["Procurement Officer","Procurement Manager","Procurement Team Member"];
const APPROVER_ROLES=["Executive Director","Director Finance & Administration","Finance Manager","Accountant","Finance Officer","Director Livestock","Livestock Director","Director Internal Oversight","Internal Oversight Director","Director Human Resources","Director Outreach","Director Community Development","Director Environment","Director Field","Director Operations","Operations Director","Outreach Director","Community Development Director","Environment Director","Field Director"];
export function procurementTeamRole(role){return TEAM_ROLES.includes(role)}
export function procurementApproverRole(role){return APPROVER_ROLES.includes(role)}
export const PROCUREMENT_PERFORMANCE_CRITERIA=[
 {key:"quality",label:"Quality / conformity of goods or services",max:2},
 {key:"delivery",label:"Timeliness of delivery / service completion",max:2},
 {key:"compliance",label:"Compliance with specifications, contract and IRPA requirements",max:2},
 {key:"value",label:"Price competitiveness / value for money",max:2},
 {key:"responsiveness",label:"Responsiveness and communication",max:1},
 {key:"documentation",label:"Documentation, invoicing and professional conduct",max:1}
];
export const PROCUREMENT_BLACKLIST_THRESHOLD=6;
export const PROCUREMENT_BLACKLIST_MONTHS=6;
export const PROCUREMENT_PROBATION_MONTHS=3;
export const PROCUREMENT_PROBATION_MAX_ENGAGEMENTS=2;

async function gateway(path,{method="GET",body}={}) {
  const user=auth.currentUser;
  if(!user) throw new Error("Sign in with an active IRPA account before using Procurement.");
  const base=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
  if(!base) throw new Error("The Procurement Gateway URL is unavailable.");
  let sessionId="";
  try{sessionId=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
  const response=await fetch(base+path,{
    method,credentials:"omit",cache:"no-store",
    headers:{Authorization:"Bearer "+await user.getIdToken(),Accept:"application/json","Content-Type":"application/json",...(sessionId?{"x-irpa-access-session":sessionId}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(result.error||"The Procurement Gateway refused the operation.");
  return result;
}
export async function getProcurementPortalData(){
  const result=await gateway("/api/procurement/records");
  return {vendors:result.vendors||[],requests:result.requests||[],blacklist:result.blacklist||[],historicalScores:result.scores||[]};
}
export async function getProcurementFinanceHandoffs(){
  const result=await gateway("/api/procurement/finance/handoffs");
  return result.handoffs||[];
}
export async function getProcurementRequest(id){
  const result=await gateway("/api/procurement/requests/"+encodeURIComponent(id));
  return result.request;
}
export async function getMyProcurementRequests(){
  const result=await getProcurementPortalData();
  const uid=auth.currentUser?.uid;
  return result.requests.filter(row=>row.requestedByUid===uid);
}
export async function getProcurementAuthorizationDeliveries(){
  const result=await gateway("/api/procurement/authorization-deliveries");
  return result.deliveries||[];
}
export async function materializeProcurementAuthorization(id){
  return gateway("/api/procurement/authorization-deliveries/materialize",{method:"POST",body:{id}});
}
export async function acknowledgeProcurementAuthorizationDelivery(id){
  return gateway("/api/procurement/authorization-deliveries/ack",{method:"POST",body:{id}});
}
export async function migrateProcurementVendorIdentifiers(){
  return gateway("/api/procurement/vendors/migrate-identifiers",{method:"POST",body:{}});
}
export async function createProcurementVendor(data){
  const result=await gateway("/api/procurement/vendors",{method:"POST",body:data});
  return result.id;
}
export async function createProcurementRequest(data){
  const result=await gateway("/api/procurement/requests",{method:"POST",body:data});
  return result.id;
}
export async function uploadProcurementQuotation(id,file,number,vendorId){
  const user=auth.currentUser;
  if(!user) throw new Error("Sign in again before uploading a quotation.");
  if(!file) throw new Error("Select a PDF quotation.");
  if(file.type&&file.type!=="application/pdf") throw new Error("Only PDF quotation documents are accepted.");
  const record=await getProcurementRequest(id);
  if(record.requestedByUid!==user.uid) throw new Error("Only the procurement requester may upload quotations.");
  if(record.status!=="Quotations Required") throw new Error("Quotation upload opens after the Gateway has generated the PR.");
  const bytes=await file.arrayBuffer();
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  const fileHash=Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,"0")).join("");
  const archive=await ensureDocumentArchiveFolder({documentId:record.requestNumber,title:record.title+" - Procurement Evidence",reference:record.requestNumber,archiveCategory:"Procurement Documents",classification:"Confidential"});
  const target=ref(null,"procurement/"+record.requestNumber+"/quotations/quotation-"+number+".pdf");
  const uploaded=await uploadBytes(target,file,{contentType:"application/pdf",purpose:"Procurement Quotation",folderId:archive.folderId,ownerUid:user.uid});
  const result=await gateway("/api/procurement/requests/quotation",{method:"POST",body:{
    requestId:id,quotationNumber:number,vendorId,fileId:target.fileId,fileName:file.name,fileHash,
    archiveUidLink:archive.archiveUidLink,archiveFolderId:archive.folderId
  }});
  return result;
}
export async function registerProcurementPR(id){
  const result=await gateway("/api/procurement/requests/pr/register",{method:"POST",body:{requestId:id}});
  return result.prNumber;
}
export async function reviewProcurementRequest(id,decision,type="request",selectedQuotationNumber=null){
  if(type==="vendor") return gateway("/api/procurement/vendors/review",{method:"POST",body:{vendorId:id,decision}});
  return gateway("/api/procurement/requests/review",{method:"POST",body:{requestId:id,decision,selectedQuotationNumber}});
}
export async function authorizeProcurementRequest(id,approverUid){
  const user=auth.currentUser;
  if(!user||user.uid!==approverUid) throw new Error("Only the selected authenticated officer may approve this procurement.");
  return submitProcurementPoApproval(id);
}
export async function generateProcurementPO(id){return initiateProcurementPo(id)}
export async function uploadProcurementEvidence(id,type,file){
  const user=auth.currentUser;
  if(!user) throw new Error("Sign in again before uploading procurement evidence.");
  if(!["deliveryNote","invoice"].includes(type)) throw new Error("Unsupported procurement evidence type.");
  if(!file||file.type&&file.type!=="application/pdf") throw new Error("Select a valid PDF document.");
  if(file.size>20*1024*1024) throw new Error("PDF document exceeds the 20 MB upload limit.");
  const record=await getProcurementRequest(id);
  if(record.requestedByUid!==user.uid) throw new Error("Only the procurement requester may upload delivery notes and invoices.");
  const archive=await ensureDocumentArchiveFolder({documentId:record.requestNumber,title:record.title+" - Procurement Evidence",reference:record.requestNumber,archiveCategory:"Procurement Documents",classification:"Confidential"});
  const target=ref(null,"procurement/"+record.requestNumber+"/"+type+".pdf");
  const uploaded=await uploadBytes(target,file,{contentType:"application/pdf",purpose:"Procurement "+type,folderId:archive.folderId,ownerUid:user.uid});
  const result=await gateway("/api/procurement/requests/evidence",{method:"POST",body:{requestId:id,type,fileName:file.name,fileId:target.fileId,archiveUidLink:archive.archiveUidLink,archiveFolderId:archive.folderId}});
  return result.status;
}
export async function verifyProcurementEvidence(id,type,decision,notes=""){
  const result=await gateway("/api/procurement/requests/evidence/verify",{method:"POST",body:{requestId:id,type,decision,notes}});
  return result.status;
}
export async function sendProcurementToFinance(id){
  const result=await gateway("/api/procurement/requests/finance-handoff",{method:"POST",body:{requestId:id}});
  return result.id;
}
export async function submitVendorPerformanceScore(vendorId,year,scores){
  const result=await gateway("/api/procurement/vendors/score",{method:"POST",body:{vendorId,year,scores}});
  return result;
}
export async function getVendorPerformanceScores(vendorId){
  const result=await gateway("/api/procurement/vendor-scores?vendorId="+encodeURIComponent(vendorId));
  return result.scores||[];
}
export async function reinstateProcurementVendor(vendorId,reason){
  return gateway("/api/procurement/vendors/reinstate",{method:"POST",body:{vendorId,reason}});
}
export async function completeProcurementVendorProbation(vendorId,reason){
  return gateway("/api/procurement/vendors/complete-probation",{method:"POST",body:{vendorId,reason}});
}
// Blacklist and probation changes are now explicit, auditable Gateway decisions.
// Calendar expiry alone must never reinstate or reclassify a vendor.
export async function refreshVendorRestriction(vendor){return vendor}
export {getProcurementPoApprovers,getProcurementPoTasks};
