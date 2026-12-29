// CI rerun after manual-only meeting verification regression correction.
// CI coverage refresh for ED finance-form issue permissions.
import React,{useEffect,useMemo,useState}from"react";
import * as XLSX from "xlsx";
import {PDFDocument,StandardFonts,rgb} from "pdf-lib";
import {IRPA_DOCUMENT_TYPES,amountInWords,IRPA_REGISTRATION_NUMBER,IRPA_TIN,IRPA_BANK_PARTICULARS,IRPA_OTHER_INCOME_CATEGORIES,IRPA_CASH_RECEIPT_ISSUER_ROLES,IRPA_CASH_RECEIPT_RECONCILER_ROLES,IRPA_INVOICE_SIGNATORY_ROLES,IRPA_FINANCE_DOCUMENT_DIRECTOR_ROLES,IRPA_DOCUMENT_GOVERNANCE_TIERS,IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES} from "./irpaDocumentTypes.mjs";
import {issueIrpaDocument,attachIssuedIrpaDocumentPdf,completeRequestDestination,approveIssuedIrpaDocument,voidIssuedIrpaDocument,listIssuedIrpaDocumentRegister,getDocumentIssuanceModuleStatus,uploadLifecycleDocument,downloadLifecycleDocument,listCashReceiptReconciliationQueue,reconcileCashReceipt,listDocumentAuthorisers,createDocumentAuthorisationRequest,getDocumentAuthorisationRequest,listDocumentAuthorisationTasks,listMyDocumentAuthorisationRequests,decideDocumentAuthorisationRequest,getExternalFormDeliveryStatus,createExternalFormDelivery,listExternalFormDeliveries,resendExternalFormDelivery,revokeExternalFormDelivery,listPendingExternalFormAuthorisations,authoriseExternalFormDelivery,sendExternalFormDelivery} from "../firebase/documentLifecycle";
import {encodeQrMatrix} from "./qrCode.mjs";
import InitiatorFormReview from "../authorization/InitiatorFormReview.jsx";
import DocumentAuthorizationProgressTracker from "./DocumentAuthorizationProgressTracker.jsx";
import {filterInitiatorDocumentEntries,mergeInitiatorDocumentEntries} from "./initiatorDocumentAccess.mjs";
import { validateSignaturePrerequisiteDeclaration, isExternalSignatureDeclaration } from "../authorization/signaturePrerequisiteDeclaration.mjs";

const mm=value=>value*72/25.4;
async function loadLetterheadPng(){
 try{
  const response=await fetch("/assets/letterhead.svg",{cache:"no-store"});
  if(!response.ok)throw new Error("HTTP "+response.status);
  const imageUrl=URL.createObjectURL(await response.blob());
  const image=new Image();
  image.decoding="async";
  try{
   image.src=imageUrl;
   await image.decode();
   const canvas=document.createElement("canvas");canvas.width=1588;canvas.height=2246;
   const context=canvas.getContext("2d");if(!context)throw new Error("Canvas unavailable");
   context.drawImage(image,0,0,1588,2246);
   const png=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("PNG conversion failed")),"image/png"));
   return new Uint8Array(await png.arrayBuffer());
  }finally{URL.revokeObjectURL(imageUrl);}
 }catch(error){
  throw new Error("The approved IRPA logo and letterhead are required for document issuance; PDF generation was stopped: "+(error?.message||String(error)));
 }
}

const fieldLabel=value=>({funder:"Grantor / Funding Institution",funderAddress:"Grantor Address",grantReference:"Grant / Funding Agreement Reference",fundingAgreementDate:"Funding Agreement Date",fundingPeriod:"Funding Period",fundingMilestone:"Agreed Funding Tranche / Milestone",supplierInvoiceReference:"Supplier Invoice Reference"}[value]||String(value).replace(/([A-Z])/g," $1").replace(/^./,c=>c.toUpperCase()));
const moneyField=new Set(["amount","estimatedAmount","taxAmount"]);
const dateField=new Set(["date","closingDate","retirementDate","periodStart","periodEnd","requiredByDate","paymentDueDate","fundingAgreementDate"]);
const multiField=new Set(["items","travelDates","inspection","otherIncomeExplanation"]);
const classificationOptions=["Public","Internal","Confidential","Restricted"];
const initialFields=spec=>Object.fromEntries(spec.fields.map(key=>[key,key==="currency"?"TZS":key==="incomeCategory"?"MEMBERSHIP":key==="classification"?"Internal":dateField.has(key)&&key==="date"?new Date().toISOString().slice(0,10):""]));

function financeWorksheetRows({spec,fields,issued}){
 const rows=[["IMPROVEMENT OF RANGELAND IN PASTORAL AREAS (IRPA)",""],[spec.label.toUpperCase(),""],["Reference",issued.reference],["Date issued",new Date(issued.issuedAt||Date.now()).toLocaleDateString("en-GB")],["NGO Registration No.",IRPA_REGISTRATION_NUMBER],["TIN",IRPA_TIN],["PARTICULARS","DETAILS"]];
 for(const key of spec.fields){const value=fields[key]??"";rows.push([spec.code==="INV"&&key==="amount"?"Agreed funding claim amount":fieldLabel(key),Array.isArray(value)?value.join(", "):String(value)]);}
 const amountValue=fields.amount??fields.estimatedAmount;if(amountValue!==undefined&&amountValue!=="")rows.push(["Amount in words",amountInWords(Number(amountValue),String(fields.currency||"TZS").toUpperCase())]);
 if(fields.authorisationStatus==="APPROVED"){
  rows.push(["Authorised by",String(fields.authorisingOfficerName||fields.authorisingOfficerUid||"Verified officer")+" · "+String(fields.authorisingOfficerRole||"")]);
  rows.push(["Approval record","APPROVED · "+(fields.authorisedAt?new Date(fields.authorisedAt).toLocaleString("en-GB"):"Timestamp recorded")+" · Request "+String(fields.authorisationRequestId||"")]);
 }
 if(spec.code==="INV"){
  const currency=String(fields.currency||"TZS").toUpperCase(),account=IRPA_BANK_PARTICULARS.accounts[currency];if(!account)throw new Error("No IRPA receiving account is configured for "+currency+".");
  rows.push(["PAYMENT DETAILS",""],["Beneficiary",IRPA_BANK_PARTICULARS.beneficiary],["Bank",IRPA_BANK_PARTICULARS.bankName],["Branch",IRPA_BANK_PARTICULARS.branch],["Branch address",IRPA_BANK_PARTICULARS.branchAddress],["Bank address",IRPA_BANK_PARTICULARS.bankAddress],[currency+" account",account],["SWIFT/BIC",IRPA_BANK_PARTICULARS.swift],["Payment reference",IRPA_BANK_PARTICULARS.paymentReference]);
 }
 rows.push(["QR verification URL",issued.verificationUrl]);return rows;
}
function buildFinanceWorkbook({spec,fields,issued}){
 const rows=financeWorksheetRows({spec,fields,issued}),sheet=XLSX.utils.aoa_to_sheet(rows);
 sheet["!cols"]=[{wch:34},{wch:76}];sheet["!merges"]=[{s:{r:0,c:0},e:{r:0,c:1}},{s:{r:1,c:0},e:{r:1,c:1}},{s:{r:6,c:0},e:{r:6,c:1}}];
 sheet["!autofilter"]={ref:"A7:B"+rows.length};sheet["!pageSetup"]={orientation:"portrait",paperSize:9,fitToWidth:1,fitToHeight:0};
 const workbook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(workbook,sheet,"IRPA Finance Document");return XLSX.write(workbook,{bookType:"xlsx",type:"array"});
}
function downloadIssuedWorkbook(bytes,reference){
 const blob=new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),url=URL.createObjectURL(blob),anchor=document.createElement("a");
 anchor.href=url;anchor.download=reference+".xlsx";document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);
}
async function renderFinancePdf({spec,fields,issued}){
 const pdf=await PDFDocument.create(),regular=await pdf.embedFont(StandardFonts.TimesRoman),bold=await pdf.embedFont(StandardFonts.TimesRomanBold);
 const ink=rgb(.12,.16,.19),muted=rgb(.35,.39,.42),rule=rgb(.68,.76,.71),green=rgb(.91,.95,.92),white=rgb(1,1,1);
 const letterheadBytes=await loadLetterheadPng(),letterheadImage=await pdf.embedPng(letterheadBytes),qr=encodeQrMatrix(issued.verificationUrl);
 const pageWidth=mm(210),pageHeight=mm(297),left=mm(24),right=mm(186),contentWidth=right-left,bottom=mm(27);
 const labelWidth=mm(49),valueWidth=contentWidth-labelWidth;
 let page=null,y=0,pageNumber=0;
 const drawStationery=target=>target.drawImage(letterheadImage,{x:0,y:0,width:pageWidth,height:pageHeight});
 const newPage=()=>{
  page=pdf.addPage([pageWidth,pageHeight]);pageNumber++;drawStationery(page);y=mm(220);
  page.drawText(String(spec.label||"IRPA DOCUMENT").toUpperCase(),{x:left,y:y+mm(3),size:7,font:bold,color:muted});
  page.drawLine({start:{x:left,y:y-mm(1)},end:{x:right,y:y-mm(1)},color:rule,thickness:.8});y-=mm(5);
 };
 const wrap=(value,font,size,maxWidth)=>{
  const words=String(value??"—").split(/\s+/),lines=[];let current="";
  for(const word of words){const next=current?current+" "+word:word;if(current&&font.widthOfTextAtSize(next,size)>maxWidth){lines.push(current);current=word;}else current=next;}
  if(current)lines.push(current);return lines.length?lines:["—"];
 };
 const ensure=(height)=>{if(!page||y-height<bottom)newPage();};
 const section=(heading)=>{
  ensure(mm(10));y-=mm(1);
  page.drawRectangle({x:left,y:y-mm(7),width:contentWidth,height:mm(7),color:green,borderColor:rule,borderWidth:.45});
  page.drawText(heading.toUpperCase(),{x:left+mm(2),y:y-mm(4.8),size:7.5,font:bold,color:ink});y-=mm(9);
 };
 const row=(label,value,{strong=false}={})=>{
  const labelLines=wrap(label,bold,7,labelWidth-mm(5)),valueLines=wrap(value,regular,7.5,valueWidth-mm(5));
  const lineCount=Math.max(labelLines.length,valueLines.length),height=Math.max(mm(6.5),lineCount*mm(3.7)+mm(2));
  ensure(height);
  page.drawRectangle({x:left,y:y-height,width:contentWidth,height,color:white,borderColor:rule,borderWidth:.35});
  page.drawLine({start:{x:left+labelWidth,y},end:{x:left+labelWidth,y:y-height},color:rule,thickness:.35});
  labelLines.forEach((lineText,index)=>page.drawText(lineText,{x:left+mm(2),y:y-mm(4)-index*mm(3.7),size:7,font:bold,color:muted}));
  valueLines.forEach((lineText,index)=>page.drawText(lineText,{x:left+labelWidth+mm(2),y:y-mm(4)-index*mm(3.7),size:7.5,font:strong?bold:regular,color:ink}));
  y-=height;
 };
 const reviewTable=(entries)=>{
  const columns=[
   {key:"stage",label:"Stage",width:mm(17)},
   {key:"officer",label:"Officer",width:mm(32)},
   {key:"decision",label:"Decision",width:mm(27)},
   {key:"dateTime",label:"Date-time (EAT)",width:mm(37)},
   {key:"comments",label:"Comments",width:contentWidth-mm(113)}
  ];
  const drawLine=(values,header=false)=>{
   const wrapped=columns.map(column=>wrap(values[column.key]||"—",header?bold:regular,header?6.2:6.5,column.width-mm(2)));
   const height=Math.max(mm(header?9:8),Math.max(...wrapped.map(lines=>lines.length))*mm(3.3)+mm(3));
   ensure(height);
   let x=left;
   columns.forEach((column,index)=>{
    page.drawRectangle({x,y:y-height,width:column.width,height,color:header?green:white,borderColor:rule,borderWidth:.35});
    wrapped[index].forEach((lineText,lineIndex)=>page.drawText(lineText,{x:x+mm(1),y:y-mm(4)-lineIndex*mm(3.3),size:header?6.2:6.5,font:header?bold:regular,color:header?ink:muted}));
    x+=column.width;
   });
   y-=height;
  };
  drawLine(Object.fromEntries(columns.map(column=>[column.key,column.label])),true);
  const rows=entries.length?entries:[{stage:"—",officer:"—",decision:"—",dateTime:"—",comments:"No review-stage record returned by the issuing service."}];
  rows.forEach((entry,index)=>{
   const timestamp=entry.decidedAt||entry.approvedAt||entry.timestamp||"";
   const dateTime=timestamp?(new Date(timestamp).toString()==="Invalid Date"?String(timestamp):new Date(timestamp).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam"})):"—";
   drawLine({
    stage:String(entry.stage||entry.stageName||index+1),
    officer:String(entry.officerName||entry.officerUid||entry.uid||"—"),
    decision:String(entry.decision||entry.status||"Pending"),
    dateTime,
    comments:String(entry.comments||entry.reason||"—")
   });
  });
 };
 const tableRows=Array.isArray(fields.items)?fields.items.map((item,index)=>({label:"Item "+(index+1),value:typeof item==="string"?item:Object.entries(item||{}).map(([key,value])=>fieldLabel(key)+": "+String(value??"")).join(" · ")})):[];
 newPage();
 section("Document title and control");
 row("Document type",spec.label,{strong:true});
 row("Status",String(issued.approvalStatus||issued.issuanceStatus||issued.status||"ISSUED").replaceAll("_"," "));
 row("Reference",issued.reference||"Pending server reference");
 row("Portal",spec.destinationPortal||spec.portal);
 row("Responsible department",spec.department||"—");
 row("Version",String(issued.documentVersion||spec.version||"1.0"));
 row("Issued date",issued.issuedAt?new Date(issued.issuedAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam"}):"Server issue timestamp pending");
 section("Document particulars");
 if(tableRows.length){
  const itemKeys=Object.keys(fields.items[0]||{});
  if(itemKeys.length)row("Item columns",itemKeys.map(fieldLabel).join(" · "));
  tableRows.forEach(item=>row(item.label,item.value));
 }
 for(const key of spec.fields){
  if(key==="items")continue;
  const value=fields[key];
  if(value===undefined||value===null||String(value).trim()==="")continue;
  row(fieldLabel(key),Array.isArray(value)?value.join(", "):String(value));
 }
 const amountValue=fields.amount??fields.estimatedAmount;
 if(amountValue!==undefined&&amountValue!==""){
  try{row("Amount in words",amountInWords(Number(amountValue),String(fields.currency||"TZS").toUpperCase()));}catch{}
 }
 if(spec.code==="INV"){
  const currency=String(fields.currency||"TZS").toUpperCase(),account=IRPA_BANK_PARTICULARS.accounts[currency];
  if(!account)throw new Error("No IRPA receiving account is configured for "+currency+".");
  section("IRPA receiving bank details");
  row("Beneficiary",IRPA_BANK_PARTICULARS.beneficiary);row("Bank",IRPA_BANK_PARTICULARS.bankName);row("Branch",IRPA_BANK_PARTICULARS.branch);
  row("Branch address",IRPA_BANK_PARTICULARS.branchAddress);row("Bank address",IRPA_BANK_PARTICULARS.bankAddress);row(currency+" account",account);
  row("SWIFT/BIC",IRPA_BANK_PARTICULARS.swift);row("Payment reference",IRPA_BANK_PARTICULARS.paymentReference);
 }
 section("Review and authorisation");
 const reviewRows=Array.isArray(issued.reviewAuthorisations)?issued.reviewAuthorisations:Array.isArray(issued.authorisationHistory)?issued.authorisationHistory:[];
 reviewTable(reviewRows);
 const approved=String(issued.approvalStatus||"").toUpperCase()==="APPROVED"&&Boolean(issued.approvedAt)&&Boolean(issued.approvedByUid);
 // Reserve the release section and QR together so the QR cannot be stranded on a nearly blank page.
 ensure(mm(100));
 if(approved){
  section("Final release and archive");
  row("Release status","APPROVED",{strong:true});
  row("Authorising officer UID",issued.approvedByUid);
  row("Approval date and time (EAT)",new Date(issued.approvedAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam"}));
  row("Conditions",issued.approvalConditions||"No additional conditions recorded.");
  row("Document UID",issued.documentId||"UID not returned");
  row("Archive reference",issued.archivePath||issued.archiveFolderId||"Archive reference not returned");
  row("Audit trail",issued.auditTrailId||issued.auditId||"Audit reference not returned");
 }else{
  section("Issue verification");
  row("Release status","Awaiting completed server-side approval; this copy is not an approved final release.");
  row("Document UID",issued.documentId||"UID not returned");
 }
 const qrSize=mm(25),quiet=4,modules=qr.length,module=qrSize/(modules+quiet*2);
 const qrBlockHeight=mm(30);
 if(y-qrBlockHeight<bottom)newPage();
 const qrX=left,qrY=y-qrSize-mm(2);
 page.drawRectangle({x:qrX,y:qrY,width:qrSize,height:qrSize,color:white,borderColor:rule,borderWidth:.45});
 for(let r=0;r<modules;r++)for(let c=0;c<modules;c++)if(qr[r][c])page.drawRectangle({x:qrX+module*(c+quiet),y:qrY+module*(modules+quiet-1-r),width:module,height:module,color:ink});
 page.drawText("SCAN TO VERIFY IRPA DOCUMENT",{x:qrX+qrSize+mm(4),y:qrY+mm(18),size:7,font:bold,color:ink});
 page.drawText(String(issued.verificationUrl||"Verification URL unavailable"),{x:qrX+qrSize+mm(4),y:qrY+mm(12),size:6,font:regular,color:muted,maxWidth:contentWidth-qrSize-mm(5)});
 y=qrY-mm(4);
 const pages=pdf.getPages();
 pages.forEach((target,index)=>{
  target.drawLine({start:{x:left,y:mm(20)},end:{x:right,y:mm(20)},color:rule,thickness:.45});
  target.drawText("IRPA · "+String(spec.code||"DOC")+" · "+String(issued.reference||"PENDING"),{x:left,y:mm(14),size:6,font:regular,color:muted});
  const pageLabel="Page "+(index+1)+" of "+pages.length,tw=regular.widthOfTextAtSize(pageLabel,6);
  target.drawText(pageLabel,{x:right-tw,y:mm(14),size:6,font:regular,color:muted});
 });
 return await pdf.save();
}
async function renderLetterheadPdf({spec,fields,issued}){
 // Controlled documents share the approved IRPA stationery and V2 control layout;
 // each type retains its own declared body fields and destination metadata.
 return renderFinancePdf({spec,fields,issued});
}

function downloadIssuedPdf(bytes,reference){
 const blob=new Blob([bytes],{type:"application/pdf"}),url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download=reference+".pdf";document.body.appendChild(a);a.click();a.remove();
 window.setTimeout(()=>URL.revokeObjectURL(url),1500);
}

export default function IrpaDocumentIssueWorkspace({portal,profile,employee,initiatorOnly=false,allowedDocumentTypes=[]}){
 const [activeAuthority,setActiveAuthority]=useState(()=>{try{return String(window.sessionStorage.getItem("irpaActiveAccessAuthority")||"").trim()}catch{return ""}});
 useEffect(()=>{
  let active=true;
  const refreshAuthority=()=>{let next="";try{next=String(window.sessionStorage.getItem("irpaActiveAccessAuthority")||"").trim()}catch{}if(active)setActiveAuthority(current=>current===next?current:next)};
  refreshAuthority();
  const timer=window.setInterval(refreshAuthority,250);
  return()=>{active=false;window.clearInterval(timer)};
 },[]);
 const entries=useMemo(()=>Object.entries(IRPA_DOCUMENT_TYPES).filter(([key,spec])=>key!=="DOCUMENT_REGISTER"&&key!=="DONOR_INVOICE"&&(!portal||(spec.destinationPortal||spec.portal)===portal)),[portal]);
 const isExecutiveDirector=activeAuthority==="Executive Director";
 const isCashReceiptIssuer=IRPA_CASH_RECEIPT_ISSUER_ROLES.includes(activeAuthority);
 const isCashReceiptReconciler=IRPA_CASH_RECEIPT_RECONCILER_ROLES.includes(activeAuthority);

 const financeRoles=["Finance Personnel","Finance Manager","Accountant","Finance Officer","Executive Director","Director Finance & Administration","Director of Finance and Administration","Director Finance and Administration"];
 const procurementRoles=["Procurement Officer","Procurement Manager","Procurement Team Member","Executive Director"];
 const procurementApproverRoles=["Procurement Manager","Executive Director","Director Livestock","Livestock Director","Director Internal Oversight","Internal Oversight Director","Director Finance & Administration","Director Human Resources","Director Outreach","Director Community Development","Director Environment","Director Operations","Outreach Director","Community Development Director","Environment Director"];
 const isFinanceAuthority=financeRoles.includes(activeAuthority);
 const isProcurementAuthority=procurementRoles.includes(activeAuthority);
 const isProcurementApprover=procurementApproverRoles.includes(activeAuthority);
 const roleEntries=entries.filter(([,spec])=>spec.issueScope==="ALL_IRPA_USERS"||isExecutiveDirector||(spec.issueScope==="DONOR_INVOICE_SIGNATORY"&&IRPA_INVOICE_SIGNATORY_ROLES.includes(activeAuthority))||(spec.issueScope==="FINANCE"&&isFinanceAuthority)||(spec.issueScope==="FINANCE_DIRECTORS"&&IRPA_FINANCE_DOCUMENT_DIRECTOR_ROLES.includes(activeAuthority))||(spec.issueScope==="CASH_RECEIPT_DIRECTORATE"&&isCashReceiptIssuer)||(spec.issueScope==="PROCUREMENT"&&isProcurementAuthority)||(spec.issueScope==="PROCUREMENT_APPROVER"&&(isProcurementApprover||activeAuthority==="Finance Officer")));
 const grantedInitiatorEntries=filterInitiatorDocumentEntries(entries,allowedDocumentTypes);
 // An INITIATOR portal is an additional access route, not a replacement for duties already granted by the selected Administrative Profile authority.
 const availableEntries=mergeInitiatorDocumentEntries(roleEntries,grantedInitiatorEntries);
 const requestedHashType=(()=>{const match=window.location.hash.match(/^#\/(?:documents|finance-forms|procurement-forms)\/([a-z0-9-]+)$/i);return match?match[1].toUpperCase().replace(/-/g,"_"):"";})();
 const [type,setType]=useState(()=>requestedHashType&&availableEntries.some(([key])=>key===requestedHashType)?requestedHashType:(availableEntries[0]?.[0]||""));
 useEffect(()=>{if(availableEntries.some(([key])=>key===type))return;const next=requestedHashType&&availableEntries.some(([key])=>key===requestedHashType)?requestedHashType:(availableEntries[0]?.[0]||"");if(next)setType(next);},[availableEntries,type,requestedHashType]);
 const requiresAuthorisation=([...IRPA_DOCUMENT_GOVERNANCE_TIERS.tier1,...IRPA_DOCUMENT_GOVERNANCE_TIERS.tier2].includes(type)&&!IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(type));
 const [authorisers,setAuthorisers]=useState([]);
 const [authorisersLoading,setAuthorisersLoading]=useState(false);
 const [authorisingOfficerUid,setAuthorisingOfficerUid]=useState("");
 const [governanceRequest,setGovernanceRequest]=useState(null);
 const [governanceBusy,setGovernanceBusy]=useState(false);
 const [ownerAuthorizationRequests,setOwnerAuthorizationRequests]=useState([]);
 const [ownerAuthorizationBusy,setOwnerAuthorizationBusy]=useState(false);
 const [ownerAuthorizationError,setOwnerAuthorizationError]=useState("");
 const governanceFieldsLocked=Boolean(governanceRequest&&governanceRequest.status!=="REJECTED");

 const spec=IRPA_DOCUMENT_TYPES[type]||availableEntries[0]?.[1];
 const [values,setValues]=useState(()=>initialFields(spec||{fields:[]}));
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(""),[issued,setIssued]=useState(null),[pendingIssue,setPendingIssue]=useState(null);
 const [reviewOpen,setReviewOpen]=useState(false);
 const [reviewToken,setReviewToken]=useState("");
 const [moduleEnabled,setModuleEnabled]=useState(false);
 const [environmentDeclared,setEnvironmentDeclared]=useState(()=>{try{return ["TRIAL","ACTUAL"].includes(window.sessionStorage.getItem("irpaDataEnvironment"))}catch{return false}});
 const [externalDeliveryEnabled,setExternalDeliveryEnabled]=useState(false);
 const [deliveryMode,setDeliveryMode]=useState("internal");
 const [signatureDeclaration,setSignatureDeclaration]=useState({type:"",externalSignerName:"",externalSignerRole:"",externalSignerEmail:""});
 const signatureDeclarationTypes=new Set(["CONTRACT","MOU","AGREEMENT","DECLARATION","CONSULTANT_DECLARATION","PARTNER_DECLARATION"]);
 const requiresSignatureDeclaration=signatureDeclarationTypes.has(type);
 const [externalAssigneeName,setExternalAssigneeName]=useState("");
 const [externalAssigneeEmail,setExternalAssigneeEmail]=useState("");
 const [externalDeliveryNote,setExternalDeliveryNote]=useState("");
 const [externalClosingDate,setExternalClosingDate]=useState(()=>new Date(Date.now()+14*86400000).toISOString().slice(0,10));
 const [externalDelivery,setExternalDelivery]=useState(null);
 const [externalShareUrl,setExternalShareUrl]=useState("");
 const [externalWhatsappUrl,setExternalWhatsappUrl]=useState("");
 const [externalDeliveries,setExternalDeliveries]=useState([]);
 const [pendingExternalAuthorisations,setPendingExternalAuthorisations]=useState([]);
 const [externalDeliveryBusy,setExternalDeliveryBusy]=useState(false);
 const externalDeliveryTypes=new Set(["REQUEST_FOR_QUOTATION","PURCHASE_ORDER","GOODS_SERVICES_RECEIVED_NOTE","DELIVERY_NOTE","INVOICE","DONOR_INVOICE","DONOR_INVOICE_FUND_REQUEST","PAYMENT_VOUCHER","CASH_RECEIPT","DONOR_FINANCIAL_REPORT","MOU","AGREEMENT","DECLARATION"]);
 const canRequestExternalSignature=externalDeliveryEnabled&&externalDeliveryTypes.has(type)&&activeAuthority!=="Board Secretary";
 useEffect(()=>{
  if(!moduleEnabled||!environmentDeclared)return;
  let active=true;
  getExternalFormDeliveryStatus().then(enabled=>{if(active)setExternalDeliveryEnabled(enabled)}).catch(()=>{if(active)setExternalDeliveryEnabled(false)});
  return()=>{active=false};
 },[moduleEnabled,environmentDeclared]);
 useEffect(()=>{
  if(!externalDeliveryEnabled||!environmentDeclared)return;
  let active=true;
  const refresh=()=>{
   listExternalFormDeliveries().then(result=>{if(active)setExternalDeliveries(result.deliveries||[])}).catch(()=>{});
   if(isExecutiveDirector)listPendingExternalFormAuthorisations().then(result=>{if(active)setPendingExternalAuthorisations(result.deliveries||[])}).catch(()=>{});
  };
  refresh();
  window.addEventListener("irpa:external-form-delivery-changed",refresh);
  return()=>{active=false;window.removeEventListener("irpa:external-form-delivery-changed",refresh)};
 },[externalDeliveryEnabled,environmentDeclared,isExecutiveDirector]);

 useEffect(()=>{
  if(!moduleEnabled||!environmentDeclared||!requiresAuthorisation||!type)return;
  let active=true;
  listMyDocumentAuthorisationRequests().then(result=>{
   if(!active)return;
   const latest=(result.requests||[]).filter(item=>item.type===type&&["REQUESTED","ASSIGNED","APPROVED","REJECTED"].includes(String(item.status||"").toUpperCase())).sort((a,b)=>String(b.updatedAt||b.createdAt||"").localeCompare(String(a.updatedAt||a.createdAt||"")))[0]||null;
   setGovernanceRequest(latest);
   if(latest){
    const restored=Object.fromEntries((spec?.fields||[]).map(key=>[key,latest.details?.[key]??""]));
    setValues(current=>({...current,...restored}));
    if(latest.assigneeUid)setAuthorisingOfficerUid(latest.assigneeUid);
   }
  }).catch(err=>{if(active)setError(err?.message||"Your document authorisation status could not be restored.");});
  return()=>{active=false;};
 },[moduleEnabled,environmentDeclared,type,requiresAuthorisation]);
 useEffect(()=>{const sync=()=>{try{setEnvironmentDeclared(["TRIAL","ACTUAL"].includes(window.sessionStorage.getItem("irpaDataEnvironment")))}catch{setEnvironmentDeclared(false)}};window.addEventListener("irpa:data-environment-changed",sync);window.addEventListener("irpa:data-environment-left",sync);return()=>{window.removeEventListener("irpa:data-environment-changed",sync);window.removeEventListener("irpa:data-environment-left",sync)}},[]);
 useEffect(()=>{
  let active=true;
  setAuthorisers([]);setAuthorisingOfficerUid("");setGovernanceRequest(null);setAuthorisersLoading(false);
  if(!moduleEnabled||!environmentDeclared||!requiresAuthorisation)return;
  setAuthorisersLoading(true);
  listDocumentAuthorisers(type).then(result=>{
   if(!active)return;
   const rows=result.authorisers||[];setAuthorisers(rows);
   if(rows.length===1)setAuthorisingOfficerUid(rows[0].uid);
  }).catch(err=>{if(active)setError(err?.message||"Eligible authorising officers could not be loaded.");})
   .finally(()=>{if(active)setAuthorisersLoading(false);});
  return()=>{active=false;};
 },[type,moduleEnabled,environmentDeclared,requiresAuthorisation]);
 useEffect(()=>{
  if(moduleEnabled)return;
  let active=true,attempts=0,retryTimer=null;
  const refreshModuleStatus=()=>{
   getDocumentIssuanceModuleStatus().then(enabled=>{if(active&&enabled)setModuleEnabled(true)}).catch(()=>{});
  };
  // Initial route loads can mount this lazy workspace just before the data
  // gate writes the selected environment. Listen for the gate event and also
  // retry briefly so a late lazy mount cannot miss that one-shot event.
  refreshModuleStatus();
  window.addEventListener("irpa:data-environment-changed",refreshModuleStatus);
  retryTimer=window.setInterval(()=>{
   if(!active||attempts>=12){window.clearInterval(retryTimer);return;}
   attempts++;
   refreshModuleStatus();
  },500);
  return()=>{active=false;if(retryTimer)window.clearInterval(retryTimer);window.removeEventListener("irpa:data-environment-changed",refreshModuleStatus);};
 },[moduleEnabled]);

 const [voidReason,setVoidReason]=useState("");
 const [registerRows,setRegisterRows]=useState([]);
 const [registerSummary,setRegisterSummary]=useState(null);
 const [registerSearch,setRegisterSearch]=useState("");
 const [registerTypeFilter,setRegisterTypeFilter]=useState("ALL");
 const [registerStatusFilter,setRegisterStatusFilter]=useState("ALL");
 const [registerView,setRegisterView]=useState("PENDING");
 const [registerPage,setRegisterPage]=useState(1);
 const [reviewDocument,setReviewDocument]=useState(null);
 const [reviewUrl,setReviewUrl]=useState("");
 const [reviewLoading,setReviewLoading]=useState(false);
 const [reviewConfirmed,setReviewConfirmed]=useState(false);
 const filteredRegisterRows=useMemo(()=>{const query=registerSearch.trim().toLowerCase();return registerRows.filter(row=>{const type=String(row.documentType||"").toUpperCase(),status=String(row.status||"").toUpperCase();const searchable=[row.reference,row.documentType,row.issuedAt,row.amount,row.currency,row.status,row.approvalStatus].join(" ").toLowerCase();return(!query||searchable.includes(query))&&(registerTypeFilter==="ALL"||type===registerTypeFilter)&&(registerStatusFilter==="ALL"||status===registerStatusFilter);});},[registerRows,registerSearch,registerTypeFilter,registerStatusFilter]);
 const registerBuckets=useMemo(()=>({PENDING:filteredRegisterRows.filter(row=>String(row.status||"").toUpperCase()==="ISSUED"&&String(row.approvalStatus||"PENDING").toUpperCase()!=="APPROVED"),AWAITING_PDF:filteredRegisterRows.filter(row=>String(row.status||"").toUpperCase()==="PENDING_PDF"),COMPLETED:filteredRegisterRows.filter(row=>String(row.approvalStatus||"").toUpperCase()==="APPROVED"&&String(row.status||"").toUpperCase()!=="VOID"),VOIDED:filteredRegisterRows.filter(row=>String(row.status||"").toUpperCase()==="VOID")}),[filteredRegisterRows]);
 const registerPageSize=10,registerViewRows=registerBuckets[registerView]||[],registerPageCount=Math.max(1,Math.ceil(registerViewRows.length/registerPageSize));
 const pagedRegisterRows=registerViewRows.slice((registerPage-1)*registerPageSize,registerPage*registerPageSize);
 useEffect(()=>{setRegisterPage(1)},[registerView,registerSearch,registerTypeFilter,registerStatusFilter]);
 const openRegisterReview=async row=>{
  if(!row?.documentId||!row?.fileId){setRegisterError("The registered PDF file reference is unavailable. This record cannot be reviewed until its archived PDF is verified.");return;}
  setReviewLoading(true);setRegisterError("");setReviewConfirmed(false);
  try{const result=await downloadLifecycleDocument(row.documentId,row.fileId);if(!result?.bytes?.length)throw new Error("The archive returned an empty document.");const blob=new Blob([result.bytes],{type:result.contentType||row.contentType||"application/pdf"});const url=URL.createObjectURL(blob);setReviewUrl(old=>{if(old)URL.revokeObjectURL(old);return url});setReviewDocument(row);}
  catch(error){setRegisterError(error?.message||"Unable to open the archived document for review.");}
  finally{setReviewLoading(false);}
 };
 const closeRegisterReview=()=>{setReviewDocument(null);setReviewConfirmed(false);setReviewUrl(old=>{if(old)URL.revokeObjectURL(old);return ""});};
 useEffect(()=>()=>{if(reviewUrl)URL.revokeObjectURL(reviewUrl)},[reviewUrl]);
 const [registerBusy,setRegisterBusy]=useState(false);
 const [registerActionBusy,setRegisterActionBusy]=useState("");
 const [registerError,setRegisterError]=useState("");
  const [cashReceiptQueue,setCashReceiptQueue]=useState([]);
 const [cashReceiptQueueBusy,setCashReceiptQueueBusy]=useState(false);
 const [cashReceiptQueueError,setCashReceiptQueueError]=useState("");
 const [cashReceiptActionBusy,setCashReceiptActionBusy]=useState("");
 const [cashReceiptNotes,setCashReceiptNotes]=useState({});
 const refreshOwnerAuthorizationRequests=async()=>{
  setOwnerAuthorizationBusy(true);setOwnerAuthorizationError("");
  try{const result=await listMyDocumentAuthorisationRequests();setOwnerAuthorizationRequests(result.requests||[]);}
  catch(err){setOwnerAuthorizationError(err?.message||"Your authorization request tracker could not be refreshed.");}
  finally{setOwnerAuthorizationBusy(false);}
 };
 useEffect(()=>{
  if(!moduleEnabled||!environmentDeclared)return;
  let active=true;
  const loadOwnerRequests=()=>{
   setOwnerAuthorizationBusy(true);setOwnerAuthorizationError("");
   listMyDocumentAuthorisationRequests().then(result=>{if(active)setOwnerAuthorizationRequests(result.requests||[]);})
    .catch(err=>{if(active)setOwnerAuthorizationError(err?.message||"Your authorization request tracker could not be loaded.");})
    .finally(()=>{if(active)setOwnerAuthorizationBusy(false);});
  };
  loadOwnerRequests();
  window.addEventListener("irpa:document-governance-changed",loadOwnerRequests);
  return()=>{active=false;window.removeEventListener("irpa:document-governance-changed",loadOwnerRequests);};
 },[moduleEnabled,environmentDeclared]);
 const [governanceTasks,setGovernanceTasks]=useState([]);
 const [,setGovernanceTasksLoaded]=useState(false);
 const [selectedGovernanceTaskId,setSelectedGovernanceTaskId]=useState("");
 const [governanceRejectReason,setGovernanceRejectReason]=useState("");
 const [governanceTaskBusy,setGovernanceTaskBusy]=useState(false);
 const [governanceTaskError,setGovernanceTaskError]=useState("");

 const isBoardSecretary=moduleEnabled&&portal==="Documents Portal"&&activeAuthority==="Board Secretary";
 const canViewRegister=moduleEnabled&&portal==="Documents Portal"&&(isExecutiveDirector||isBoardSecretary);
 const canReconcileCashReceipt=moduleEnabled&&portal==="Finance Portfolio"&&isCashReceiptReconciler;
 const canIssueDocuments=moduleEnabled&&(availableEntries.length>0||governanceRequest?.status==="APPROVED")&&requestedHashType!=="DOCUMENT_REGISTER";
 const refreshGovernanceTasks=async()=>{
  try{const result=await listDocumentAuthorisationTasks();setGovernanceTasks(result.tasks||[]);setGovernanceTaskError("");}
  catch(err){setGovernanceTaskError(err?.message||"Authorisation tasks could not be loaded.");}
  finally{setGovernanceTasksLoaded(true);}
 };
 useEffect(()=>{
  if(!moduleEnabled||!environmentDeclared)return;
  let active=true;
  listDocumentAuthorisationTasks().then(result=>{
   if(active){const tasks=result.tasks||[];setGovernanceTasks(tasks);const requested=new URLSearchParams(window.location.search).get("documentGovernanceRequest");if(requested&&tasks.some(task=>task.id===requested))setSelectedGovernanceTaskId(requested);}
  }).catch(err=>{if(active)setGovernanceTaskError(err?.message||"Authorisation tasks could not be loaded.");})
   .finally(()=>{if(active)setGovernanceTasksLoaded(true);});
  return()=>{active=false;};
 },[moduleEnabled,environmentDeclared]);
 useEffect(()=>{
  if(!moduleEnabled||!environmentDeclared)return;
  const requested=new URLSearchParams(window.location.search).get("documentGovernanceRequest");
  if(!requested)return;
  let active=true;
  getDocumentAuthorisationRequest(requested).then(result=>{
   if(!active)return;
   const request=result.request;
   const requestType=String(request?.type||"").toUpperCase();
   const requestSpec=IRPA_DOCUMENT_TYPES[requestType];
   if(!requestSpec||request.status!=="APPROVED"){
    setError("This request is not approved for document issuance or the document type is unavailable.");
    return;
   }
   setGovernanceRequest(request);
   setType(requestType);
   setValues({...initialFields(requestSpec),...(request.details||{})});
   setMessage("Approved request loaded. The approved document fields are locked; review and issue the document to complete the destination.");
  }).catch(error=>{if(active)setError(error?.message||"The approved request could not be loaded.");});
  return()=>{active=false;};
 },[moduleEnabled,environmentDeclared]);
 const portalGovernanceTasks=governanceTasks;
 const selectedGovernanceTask=portalGovernanceTasks.find(task=>task.id===selectedGovernanceTaskId)||portalGovernanceTasks[0]||null;
 const decideGovernanceTask=async decision=>{
  if(!selectedGovernanceTask)return;
  if(decision==="REJECTED"&&!governanceRejectReason.trim()){setGovernanceTaskError("A rejection reason is required.");return;}
  setGovernanceTaskBusy(true);setGovernanceTaskError("");
  try{
   await decideDocumentAuthorisationRequest(selectedGovernanceTask.id,decision,governanceRejectReason);
   setGovernanceRejectReason("");
   await refreshGovernanceTasks();
   setMessage("Request "+selectedGovernanceTask.id+" "+(decision==="APPROVED"?"approved":"rejected")+". The decision has been recorded in the governance audit.");
  }catch(err){setGovernanceTaskError(err?.message||"The authorisation decision could not be recorded.");}
  finally{setGovernanceTaskBusy(false);}
 };

 useEffect(()=>{
  if(!canViewRegister||!environmentDeclared)return;
  let active=true;
  listIssuedIrpaDocumentRegister().then(result=>{if(active){setRegisterRows(result.documents||[]);setRegisterSummary(result.summary||null);setRegisterError("");}}).catch(err=>{if(active)setRegisterError(err?.message||"The Board Secretary register could not be loaded.");});
  return()=>{active=false;};
 },[canViewRegister,environmentDeclared]);

 useEffect(()=>{if(availableEntries.length&&!availableEntries.some(([key])=>key===type)){const next=availableEntries[0][0];setType(next);setValues(initialFields(IRPA_DOCUMENT_TYPES[next]));setIssued(null);setPendingIssue(null);}},[activeAuthority,portal]);
 const updateType=next=>{setType(next);setValues(initialFields(IRPA_DOCUMENT_TYPES[next]));setDeliveryMode("internal");setExternalDelivery(null);setIssued(null);setGovernanceRequest(null);setAuthorisingOfficerUid("");setMessage("");setError("");try{window.history.replaceState({},document.title,window.location.pathname+window.location.search+"#/documents/"+next.toLowerCase().replaceAll("_","-"));}catch{}};
 const setField=(key,value)=>setValues(old=>({...old,[key]:value}));
 const words=(values.amount!==undefined||values.estimatedAmount!==undefined)&&(values.amount??values.estimatedAmount)!==""?(()=>{try{return amountInWords(Number(values.amount??values.estimatedAmount),String(values.currency||"TZS").toUpperCase())}catch{return "Enter a valid amount and currency."}})():"";
 const archivePending=async pending=>{
  if(!pending)return;
  setBusy(true);setError("");setMessage("");
  try{
   const financeWorkbook=pending.spec.department==="Finance"?buildFinanceWorkbook({spec:pending.spec,fields:pending.fields,issued:{...pending.result}}):null;
   const pdfBytes=await renderLetterheadPdf({spec:pending.spec,fields:pending.fields,issued:{...pending.result}});
   const attachment=await attachIssuedIrpaDocumentPdf(pending.result.documentId,pdfBytes,financeWorkbook);
   let destinationError="";
   const destinationRequestId=pending.result.authorisation?.requestId||"";
   if(destinationRequestId){
    try{await completeRequestDestination(destinationRequestId,pending.result.documentId,pending.result.reference);}
    catch(destinationFailure){destinationError=" The document is archived, but request destination confirmation/notification needs retry: "+(destinationFailure?.message||String(destinationFailure));}
   }
   let deliveryRecord=null,deliveryError="";
   if(pending.externalDelivery){try{const created=await createExternalFormDelivery({documentId:pending.result.documentId,documentType:type,...pending.externalDelivery});deliveryRecord=created.delivery;setExternalShareUrl(created.shareUrl||"");setExternalWhatsappUrl(created.whatsappUrl||"");}catch(deliveryFailure){deliveryError="Document issued and archived, but external delivery could not be created: "+(deliveryFailure?.message||String(deliveryFailure));}}
   const archived=await downloadLifecycleDocument(pending.result.documentId,attachment.fileId);downloadIssuedPdf(archived.bytes,pending.result.reference);
   if(financeWorkbook)downloadIssuedWorkbook(financeWorkbook,pending.result.reference);
   setIssued({...pending.result,status:attachment.issuanceStatus||"ISSUED",approvalStatus:"PENDING",fileId:attachment.fileId||null,workbookFileId:attachment.workbookFileId||null,reconciliationStatus:pending.result.reconciliationStatus||null});
   if(deliveryRecord){setExternalDelivery(deliveryRecord);setExternalDeliveries(old=>[deliveryRecord,...old.filter(item=>item.id!==deliveryRecord.id)]);}if(deliveryError)setError(deliveryError);
   setPendingIssue(null);
   await refreshOwnerAuthorizationRequests();
   setMessage((pending.spec.department==="Finance"?"Issued "+pending.result.reference+"; matching Excel workbook and spreadsheet-layout PDF archived in the controlled Finance Documents register.":"Issued "+pending.result.reference+"; standard letterhead/QR PDF archived in the controlled document register.")+(deliveryRecord?" External signature delivery: "+deliveryRecord.status+".":"")+destinationError);
   return true;
  }catch(err){setError(err?.message||"PDF archival failed. The allocated reference remains pending; retry the archive step.");return false;}
  finally{setBusy(false);}
 };
 const refreshCashReceiptQueue=async()=>{
  setCashReceiptQueueBusy(true);setCashReceiptQueueError("");
  try{const result=await listCashReceiptReconciliationQueue();setCashReceiptQueue(result.documents||[]);}
  catch(err){setCashReceiptQueueError(err?.message||"The Cash Receipt reconciliation queue could not be loaded.");}
  finally{setCashReceiptQueueBusy(false);}
 };
 useEffect(()=>{
  if(!canReconcileCashReceipt||!environmentDeclared)return;
  let active=true;
  listCashReceiptReconciliationQueue().then(result=>{if(active){setCashReceiptQueue(result.documents||[]);setCashReceiptQueueError("");}}).catch(err=>{if(active)setCashReceiptQueueError(err?.message||"The Cash Receipt reconciliation queue could not be loaded.");});
  return()=>{active=false;};
 },[canReconcileCashReceipt,environmentDeclared]);
 const downloadCashReceiptFile=async(documentId,fileId,fallbackName,errorLabel)=>{
  try{
   if(!documentId||!fileId)throw new Error("The controlled file reference is unavailable.");
   const result=await downloadLifecycleDocument(documentId,fileId);
   const blob=new Blob([result.bytes],{type:result.contentType||"application/octet-stream"});
   const url=URL.createObjectURL(blob),anchor=document.createElement("a");
   anchor.href=url;anchor.download=result.fileName||fallbackName||"cash-receipt-file";document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);
  }catch(err){setCashReceiptQueueError(err?.message||errorLabel);}
 };
 const reconcileCashReceiptRow=async row=>{
  const note=String(cashReceiptNotes[row.documentId]||"").trim();
  if(!note)return;
  setCashReceiptActionBusy(row.documentId);setCashReceiptQueueError("");
  try{
   await reconcileCashReceipt(row.documentId,note);
   setCashReceiptNotes(old=>({...old,[row.documentId]:""}));
   await refreshCashReceiptQueue();
  }catch(err){setCashReceiptQueueError(err?.message||"Cash Receipt reconciliation failed.");}
  finally{setCashReceiptActionBusy("");}
 };
 const refreshRegister=async()=>{
  setRegisterBusy(true);setRegisterError("");
  try{const result=await listIssuedIrpaDocumentRegister();setRegisterRows(result.documents||[]);setRegisterSummary(result.summary||null);}
  catch(err){setRegisterError(err?.message||"The Board Secretary register could not be refreshed.");}
  finally{setRegisterBusy(false);}
 };
 const exportRegister=()=>{
  const columns=["reference","documentType","issuedAt","amount","currency","status","approvalStatus"];
  const csv=[columns.join(","),...registerRows.map(row=>columns.map(key=>{const value=row[key]??"";return '"'+String(value).replaceAll('"','""')+'"';}).join(","))].join("\r\n");
  const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),anchor=document.createElement("a");
  anchor.href=url;anchor.download="IRPA-issued-document-register.csv";document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);
 };
 const approveRegisterRow=async row=>{
  if(!row?.documentId)return;
  setRegisterActionBusy(row.documentId);setRegisterError("");
  try{await approveIssuedIrpaDocument(row.documentId);await refreshRegister();if(reviewDocument?.documentId===row.documentId){closeRegisterReview();setRegisterView("COMPLETED");}}
  catch(err){setRegisterError(err?.message||"The document could not be approved.");}
  finally{setRegisterActionBusy("");}
 };
 const voidRegisterRow=async row=>{
  if(!row?.documentId||!voidReason.trim())return;
  setRegisterActionBusy(row.documentId);setRegisterError("");
  try{await voidIssuedIrpaDocument(row.documentId,voidReason);setVoidReason("");await refreshRegister();}
  catch(err){setRegisterError(err?.message||"The document could not be voided.");}
  finally{setRegisterActionBusy("");}
 };
 const approveIssued=async()=>{
  if(!issued?.documentId)return;
  setBusy(true);setError("");setMessage("");
  try{const result=await approveIssuedIrpaDocument(issued.documentId);setIssued(old=>({...old,approvalStatus:result.approvalStatus||"APPROVED"}));setMessage("Executive Director approval recorded for "+issued.reference+".");}
  catch(err){setError(err?.message||"The issued document could not be approved.");}
  finally{setBusy(false);}
 };
 const voidIssued=async()=>{
  if(!issued?.documentId)return;
  setBusy(true);setError("");setMessage("");
  try{const result=await voidIssuedIrpaDocument(issued.documentId,voidReason);setIssued(old=>({...old,status:"VOID",approvalStatus:"VOID"}));setMessage("Document "+(result.reference||issued.reference)+" was voided and audited.");setVoidReason("");}
  catch(err){setError(err?.message||"The issued document could not be voided.");}
  finally{setBusy(false);}
 };
 const submit=event=>{
  event.preventDefault();
  if(pendingIssue){setError("Complete the pending PDF archive before issuing another document.");return;}
  if(requiresSignatureDeclaration){try{validateSignaturePrerequisiteDeclaration(signatureDeclaration)}catch(declarationError){setError(declarationError.message);return;}}
  if(canRequestExternalSignature&&deliveryMode==="external"&&(!externalAssigneeName.trim()||!/^[^@ ]+@[^@ ]+\\.[^@ ]+$/.test(externalAssigneeEmail.trim()))){setError("External signature requires the assignee full name and a valid email address.");return;}

  if(type==="CASH_RECEIPT"){
   for(const key of ["payer","amount","paymentMethod","sourceReference"]){
    if(!String(values[key]||"").trim()){
     setError("Complete the required Cash Receipt field: "+fieldLabel(key)+".");
     return;
    }
   }
  }
  if(requiresAuthorisation||governanceRequest){
   if(!governanceRequest||governanceRequest.status==="REJECTED"){
    if(!authorisingOfficerUid){setError("Select the authorising officer before submitting this document for approval.");return;}
   }else if(governanceRequest.status!=="APPROVED"){
    setError("Refresh the authorisation request status before submitting this document.");
    return;
   }
  }
  setError("");
  setMessage("");
  setIssued(null);
  setReviewToken("IRPA-DRAFT-DOCUMENT-"+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)));
  setReviewOpen(true);
 };
 const confirmSubmit=async()=>{
  setBusy(true);setError("");setMessage("");setIssued(null);
  try{
   const canaryDocumentId=new URLSearchParams(window.location.search).get("canaryDocumentId")||undefined;
   const fields={...values,...(requiresSignatureDeclaration?{signatureDeclaration:validateSignaturePrerequisiteDeclaration(signatureDeclaration)}:{})};
   if(type==="CASH_RECEIPT"){
    for(const key of ["payer","amount","paymentMethod","sourceReference"])if(!String(fields[key]||"").trim())throw new Error("Complete the required Cash Receipt field: "+fieldLabel(key)+".");
   }
   let approvedRequestId="";
   if(requiresAuthorisation){
    if(!governanceRequest||governanceRequest.status==="REJECTED"){
     if(!authorisingOfficerUid)throw new Error("Select the authorising officer before submitting this document for approval.");
     setGovernanceBusy(true);
     try{
      const created=await createDocumentAuthorisationRequest({documentType:type,authorisingOfficerUid,details:{...fields,documentTitle:spec.label,creatorName:profile?.fullName||employee?.fullName||profile?.name||employee?.name||"",creatorAuthority:activeAuthority}});
      setGovernanceRequest(created.request);
      await refreshOwnerAuthorizationRequests();
      setMessage("Authorisation request "+created.request.id+" sent to "+(authorisers.find(item=>item.uid===authorisingOfficerUid)?.displayName||"the selected officer")+". "+(created.notificationSent?"An email alert with the enquiry and review link was sent.":"The request is available in the officer’s in-app authorisation inbox; an email alert could not be confirmed.")+" The document has not yet been issued.");
      setReviewOpen(false);
      return;
     }finally{setGovernanceBusy(false);}
    }
    if(governanceRequest.status!=="APPROVED")throw new Error(governanceRequest.status==="REJECTED"?"The authorising officer rejected this request. Review the reason or submit a new request.":"Authorisation is still pending. Refresh the request status before issuing.");
    approvedRequestId=governanceRequest.id;
   }
   const result=await issueIrpaDocument(type,fields,canaryDocumentId,approvedRequestId);
   if(result.authorisation){
    setGovernanceRequest(old=>old?{...old,status:"ISSUED"}:old);
    await refreshOwnerAuthorizationRequests();
   }
   const authorisationFields=result.authorisation?{authorisationStatus:result.authorisation.status,authorisationRequestId:result.authorisation.requestId,authorisingOfficerUid:result.authorisation.authorisingOfficerUid,authorisingOfficerName:result.authorisation.authorisingOfficerName,authorisingOfficerRole:result.authorisation.authorisingOfficerRole,authorisedAt:result.authorisation.authorisedAt}:{};
   const pending={result,spec,fields:{...fields,...authorisationFields},externalDelivery:canRequestExternalSignature&&deliveryMode==="external"?{assigneeName:externalAssigneeName.trim(),assigneeEmail:externalAssigneeEmail.trim(),note:externalDeliveryNote,closingDate:externalClosingDate}:null};
   setPendingIssue(pending);
   await archivePending(pending);
   setReviewOpen(false);
  }catch(err){
   setError(err?.message||"Unable to issue the IRPA document.");
   setReviewOpen(false);
  }finally{
   setBusy(false);
  }
 };
 const initiatorReviewFields=[
  {label:"Document form",value:spec?.label||type},
  ...(requiresSignatureDeclaration?[{label:"Completion / signature route",value:signatureDeclaration.type},...(isExternalSignatureDeclaration(signatureDeclaration.type)?[{label:"External signer name",value:signatureDeclaration.externalSignerName},{label:"External signer role",value:signatureDeclaration.externalSignerRole},{label:"External signer email",value:signatureDeclaration.externalSignerEmail}]:[])]:[]),
  ...(spec?.fields||[]).map(key=>({name:key,label:fieldLabel(key),value:values[key]??""})),
  ...(requiresAuthorisation?[
   {label:"Authorising officer",value:authorisers.find(item=>item.uid===authorisingOfficerUid)?.displayName||authorisingOfficerUid||"Not selected"},
   {label:"Authorisation status",value:isExternalSignatureDeclaration(signatureDeclaration.type)&&governanceRequest?.status==="APPROVED"?"Awaiting external delivery activation":governanceRequest?.status||"New request"}
  ]:[])
 ];

 if(!moduleEnabled||(!canIssueDocuments&&!canViewRegister&&!portalGovernanceTasks.length&&!ownerAuthorizationRequests.length))return null;
 if(requestedHashType&&requestedHashType!=="DOCUMENT_REGISTER"&&IRPA_DOCUMENT_TYPES[requestedHashType]&&!availableEntries.some(([key])=>key===requestedHashType)&&!portalGovernanceTasks.some(task=>task.type===requestedHashType)&&!(governanceRequest?.status==="APPROVED"&&governanceRequest.type===requestedHashType))return <section className="panel" role="alert"><h3>Document access not authorised</h3><p>Your current verified IRPA access authority does not permit issuing this document type. The direct link is valid, but access remains governed by the document type policy.</p></section>;
 const registerPanel=canViewRegister?<section className="panel" style={{marginBottom:14}}>
  <span className="eyebrow">{isBoardSecretary?"BOARD SECRETARY · GOVERNANCE REGISTER":"EXECUTIVE DIRECTOR · ISSUED DOCUMENT CONTROL"}</span>
  <h3 style={{margin:"5px 0"}}>IRPA Documents Inbox</h3>
  <p className="panel-description">{isBoardSecretary?"Read-only governance register. PDF file references and approval actions remain unavailable in this authority.":"Review the complete archived PDF before approving. Pending, completed and voided records are separated into dedicated inboxes."}</p>
  {registerBuckets.PENDING.length>0&&<div className="error-message action-feedback" role="alert" aria-live="polite">{registerBuckets.PENDING.length} issued document(s) are awaiting Executive Director review.</div>}
  {registerBuckets.AWAITING_PDF.length>0&&<div className="auth-message" role="status">{registerBuckets.AWAITING_PDF.length} issued document(s) are awaiting their archived PDF.</div>}
  <div className="form-grid" style={{marginTop:12}}><div className="form-field"><label htmlFor="irpa-issued-register-search">Search register</label><input id="irpa-issued-register-search" type="search" value={registerSearch} onChange={event=>setRegisterSearch(event.target.value)} placeholder="Search reference, type, amount or status" /></div><div className="form-field"><label htmlFor="irpa-issued-register-type-filter">Filter by document type</label><select id="irpa-issued-register-type-filter" value={registerTypeFilter} onChange={event=>setRegisterTypeFilter(event.target.value)}><option value="ALL">All document types</option>{Array.from(new Set(registerRows.map(row=>String(row.documentType||"").toUpperCase()).filter(Boolean))).sort().map(type=><option key={type} value={type}>{fieldLabel(type)}</option>)}</select></div><div className="form-field"><label htmlFor="irpa-issued-register-status-filter">Filter by status</label><select id="irpa-issued-register-status-filter" value={registerStatusFilter} onChange={event=>setRegisterStatusFilter(event.target.value)}><option value="ALL">All statuses</option>{Array.from(new Set(registerRows.map(row=>String(row.status||"").toUpperCase()).filter(Boolean))).sort().map(status=><option key={status} value={status}>{fieldLabel(status)}</option>)}</select></div></div>
  <div className="form-actions" role="tablist" aria-label="Document inbox">
   <button type="button" role="tab" aria-selected={registerView==="PENDING"} className={registerView==="PENDING"?"":"secondary-button"} onClick={()=>setRegisterView("PENDING")}>Pending review ({registerBuckets.PENDING.length})</button>
   <button type="button" role="tab" aria-selected={registerView==="AWAITING_PDF"} className={registerView==="AWAITING_PDF"?"":"secondary-button"} onClick={()=>setRegisterView("AWAITING_PDF")}>Awaiting PDF ({registerBuckets.AWAITING_PDF.length})</button>
   <button type="button" role="tab" aria-selected={registerView==="COMPLETED"} className={registerView==="COMPLETED"?"":"secondary-button"} onClick={()=>setRegisterView("COMPLETED")}>Completed ({registerBuckets.COMPLETED.length})</button>
   <button type="button" role="tab" aria-selected={registerView==="VOIDED"} className={registerView==="VOIDED"?"":"secondary-button"} onClick={()=>setRegisterView("VOIDED")}>Voided ({registerBuckets.VOIDED.length})</button>
  </div>
  <p role="status">Showing {pagedRegisterRows.length} of {registerViewRows.length} {registerView.toLowerCase()} records · page {registerPage} of {registerPageCount}.</p>
  <div style={{display:"grid",gap:10}}>
   {pagedRegisterRows.map(row=><article key={row.documentId||row.reference} className="panel" style={{margin:0}}>
    <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap",alignItems:"flex-start"}}>
     <div><strong>{row.reference}</strong><div>{fieldLabel(row.documentType)} · {row.issuedAt?new Date(row.issuedAt).toLocaleDateString("en-GB"):"Date unavailable"}</div><div>{row.amount===null?"—":String(row.amount)+" "+(row.currency||"")}</div><small>Issuance: {row.status||"—"} · Approval: {row.approvalStatus||"PENDING"}</small></div>
     <div className="form-actions">{isExecutiveDirector&&<button type="button" className="secondary-button" onClick={()=>openRegisterReview(row)} disabled={reviewLoading||!row.fileId}>{reviewLoading?"Opening…":"Review document"}</button> }
     {isExecutiveDirector&&registerView==="PENDING"&&<button type="button" disabled={Boolean(registerActionBusy)||row.status==="VOID"||row.approvalStatus==="APPROVED"||!row.fileId} onClick={()=>{if(reviewDocument?.documentId===row.documentId&&reviewConfirmed)approveRegisterRow(row);else openRegisterReview(row)}}>{registerActionBusy===row.documentId?"Saving…":"Approve after review"}</button>}
     {isExecutiveDirector&&registerView!=="VOIDED"&&<button type="button" className="secondary-button" disabled={Boolean(registerActionBusy)||row.status==="VOID"||!voidReason.trim()} onClick={()=>voidRegisterRow(row)}>Void</button>}</div>
    </div>
   </article>)}
  </div>
  <div className="form-actions" style={{justifyContent:"space-between"}}><button type="button" className="secondary-button" disabled={registerPage<=1} onClick={()=>setRegisterPage(page=>Math.max(1,page-1))}>Previous</button><span>Page {registerPage} / {registerPageCount}</span><button type="button" className="secondary-button" disabled={registerPage>=registerPageCount} onClick={()=>setRegisterPage(page=>Math.min(registerPageCount,page+1))}>Next</button></div>
  {!registerViewRows.length&&!registerError&&<p>{registerRows.length?"No records in this inbox match the selected search and filters.":"No issued IRPA documents are recorded yet."}</p>}
  {reviewDocument&&<div role="dialog" aria-modal="true" aria-label={"Review "+reviewDocument.reference} className="panel" style={{position:"relative",marginTop:14,border:"2px solid var(--border-color, #64748b)"}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap"}}><div><h3>Document review</h3><strong>{reviewDocument.reference}</strong><div>{fieldLabel(reviewDocument.documentType)} · {reviewDocument.fileName||"Archived PDF"}</div></div><button type="button" className="secondary-button" onClick={closeRegisterReview}>Close review</button></div>
   <iframe title={"Archived PDF "+reviewDocument.reference} src={reviewUrl} style={{width:"100%",height:"min(72vh,760px)",minHeight:420,border:"1px solid var(--border-color, #64748b)",borderRadius:8,marginTop:12}}/>
   {isExecutiveDirector&&<div className="form-actions" style={{marginTop:12}}><label style={{display:"flex",alignItems:"center",gap:8}}><input type="checkbox" checked={reviewConfirmed} onChange={event=>setReviewConfirmed(event.target.checked)}/>I have opened and reviewed the complete document.</label><button type="button" disabled={!reviewConfirmed||Boolean(registerActionBusy)||reviewDocument.approvalStatus==="APPROVED"||reviewDocument.status==="VOID"} onClick={()=>approveRegisterRow(reviewDocument)}>{registerActionBusy===reviewDocument.documentId?"Approving…":"Approve reviewed document"}</button></div>}
  </div>}
 </section>:null;
 const governanceTasksPanel=portalGovernanceTasks.length?<section className="panel" style={{marginBottom:14}}>
  <span className="eyebrow">DOCUMENT GOVERNANCE · AUTHORISATION INBOX</span>
  <h3 style={{margin:"5px 0"}}>Requests awaiting your decision</h3>
  <p className="panel-description">Review the creator's enquiry and document details. Approval or rejection is recorded against your verified officer identity.</p>
  <div className="form-actions"><button type="button" className="secondary-button" onClick={refreshGovernanceTasks} disabled={governanceTaskBusy}>Refresh requests</button></div>
  <div className="form-field"><label htmlFor="irpa-governance-task-select">Assigned request</label>
   <select id="irpa-governance-task-select" value={selectedGovernanceTask?.id||""} onChange={event=>{setSelectedGovernanceTaskId(event.target.value);setGovernanceRejectReason("");}}>
    {portalGovernanceTasks.map(task=><option key={task.id} value={task.id}>{task.type} · {task.id} · {task.requesterRole||"Requester"}</option>)}
   </select>
  </div>
  {selectedGovernanceTask&&<div className="auth-message" style={{marginTop:10}}>
   <p><strong>Document:</strong> {IRPA_DOCUMENT_TYPES[selectedGovernanceTask.type]?.label||selectedGovernanceTask.type}</p>
   <p><strong>Request reference:</strong> {selectedGovernanceTask.id}</p>
   <p><strong>Created by UID:</strong> {selectedGovernanceTask.requesterUid}</p>
   <p><strong>Creator authority:</strong> {selectedGovernanceTask.requesterRole||"Not recorded"}</p>
   <p><strong>Submitted:</strong> {selectedGovernanceTask.createdAt?new Date(selectedGovernanceTask.createdAt).toLocaleString("en-GB"):"—"}</p>
   <strong>Enquiry / document details</strong>
   <dl>{Object.entries(selectedGovernanceTask.details||{}).map(([key,value])=><React.Fragment key={key}><dt>{fieldLabel(key)}</dt><dd>{Array.isArray(value)?value.join(", "):typeof value==="object"?JSON.stringify(value):String(value??"—")}</dd></React.Fragment>)}</dl>
   <div className="form-field"><label htmlFor="irpa-governance-rejection-reason">Rejection reason (required to reject)</label><textarea id="irpa-governance-rejection-reason" rows={2} value={governanceRejectReason} onChange={event=>setGovernanceRejectReason(event.target.value)} /></div>
   <div className="form-actions"><button type="button" disabled={governanceTaskBusy} onClick={()=>decideGovernanceTask("APPROVED")}>{governanceTaskBusy?"Saving…":"Approve request"}</button><button type="button" className="secondary-button" disabled={governanceTaskBusy||!governanceRejectReason.trim()} onClick={()=>decideGovernanceTask("REJECTED")}>Reject request</button></div>
  </div>}
  {governanceTaskError&&<div className="error-message action-feedback" role="alert">{governanceTaskError}</div>}
 </section>:null;
 return <>{moduleEnabled&&environmentDeclared&&<DocumentAuthorizationProgressTracker requests={ownerAuthorizationRequests} loading={ownerAuthorizationBusy} error={ownerAuthorizationError} onRefresh={refreshOwnerAuthorizationRequests}/>}{governanceTasksPanel}{registerPanel}{canIssueDocuments&&<section className="panel" style={{marginBottom:14}}> 
  <span className="eyebrow">IRPA CONTROLLED DOCUMENT FORMS</span>
  <h3 data-irpa-keep-visible style={{margin:"5px 0"}}>Issue an IRPA Document</h3>
  <p className="panel-description">Create a type-specific institutional record with a transactional sequence and public verification token.</p>
  <form onSubmit={submit}>
   <div className="form-field"><label>Document form</label><select value={type} disabled={busy||Boolean(pendingIssue)} onChange={event=>updateType(event.target.value)}>{availableEntries.map(([key,value])=><option key={key} value={key}>{value.label}</option>)}</select></div>
   {requiresSignatureDeclaration&&<section className="auth-message signature-declaration-control" style={{marginTop:12}}><strong>Required completion / signature declaration</strong><div className="form-field"><label htmlFor="document-signature-declaration">Completion / signature route <span aria-hidden="true">*</span></label><select id="document-signature-declaration" value={signatureDeclaration.type} required disabled={busy||Boolean(pendingIssue)} onChange={event=>setSignatureDeclaration({type:event.target.value,externalSignerName:"",externalSignerRole:"",externalSignerEmail:""})}><option value="">Select completion / signature route</option><option value="Internal completion">Internal completion</option><option value="Requires external signature">Requires external signature</option></select></div>{isExternalSignatureDeclaration(signatureDeclaration.type)&&<div className="form-grid"><div className="form-field"><label htmlFor="document-external-signer-name">External signer name</label><input id="document-external-signer-name" required value={signatureDeclaration.externalSignerName} onChange={event=>setSignatureDeclaration(old=>({...old,externalSignerName:event.target.value}))}/></div><div className="form-field"><label htmlFor="document-external-signer-role">External signer role</label><input id="document-external-signer-role" required value={signatureDeclaration.externalSignerRole} onChange={event=>setSignatureDeclaration(old=>({...old,externalSignerRole:event.target.value}))}/></div><div className="form-field"><label htmlFor="document-external-signer-email">External signer email</label><input id="document-external-signer-email" type="email" required value={signatureDeclaration.externalSignerEmail} onChange={event=>setSignatureDeclaration(old=>({...old,externalSignerEmail:event.target.value}))}/></div></div>}</section>}\n   {canRequestExternalSignature&&<section className="auth-message" style={{marginTop:12}}>
    <strong>Completion method</strong>
    <div className="form-grid" style={{marginTop:8}}>
     <label><input type="radio" name="external-delivery-mode" value="internal" checked={deliveryMode==="internal"} onChange={()=>setDeliveryMode("internal")}/> Internal completion</label>
     <label><input type="radio" name="external-delivery-mode" value="external" checked={deliveryMode==="external"} onChange={()=>setDeliveryMode("external")}/> Requires external signature</label>
    </div>
    {deliveryMode==="external"&&<div className="form-grid" style={{marginTop:10}}>
     <div className="form-field"><label htmlFor="external-assignee-name">Assignee full name *</label><input id="external-assignee-name" value={externalAssigneeName} onChange={event=>setExternalAssigneeName(event.target.value)} required maxLength={100} disabled={busy}/></div>
     <div className="form-field"><label htmlFor="external-assignee-email">Assignee email *</label><input id="external-assignee-email" type="email" value={externalAssigneeEmail} onChange={event=>setExternalAssigneeEmail(event.target.value)} required maxLength={254} disabled={busy}/></div>
     <div className="form-field form-field-wide"><label htmlFor="external-delivery-note">Optional note</label><textarea id="external-delivery-note" rows={2} value={externalDeliveryNote} onChange={event=>setExternalDeliveryNote(event.target.value)} maxLength={1000} disabled={busy}/></div>
     <div className="form-field"><label htmlFor="external-closing-date">Closing date</label><input id="external-closing-date" type="date" value={externalClosingDate} min={new Date().toISOString().slice(0,10)} onChange={event=>setExternalClosingDate(event.target.value)} disabled={busy}/></div>
    </div>}
   </section>}
   {requiresAuthorisation&&<section className="auth-message" style={{marginTop:12}}>
    <strong>Independent authorisation required</strong>
    <p>Select the officer authorised for {spec?.label}. The system will send the officer the enquiry details and a tracked review link. This document will not be issued until approval is recorded.</p>
    <div className="form-field"><label htmlFor="irpa-authorising-officer">Authorising officer <span aria-hidden="true">*</span></label>
     <select id="irpa-authorising-officer" value={authorisingOfficerUid} onChange={event=>{setAuthorisingOfficerUid(event.target.value);setGovernanceRequest(null);}} disabled={authorisersLoading||governanceBusy||Boolean(governanceRequest&&governanceRequest.status!=="REJECTED")} required>
      <option value="">{authorisersLoading?"Loading eligible officers…":"Select an authorised officer"}</option>
      {authorisers.map(officer=><option key={officer.uid} value={officer.uid}>{officer.displayName} — {officer.authorityRole}</option>)}
     </select>
    </div>
    {governanceRequest&&<div role="status" style={{marginTop:10}}>
     <p><strong>Request:</strong> {governanceRequest.id} · <strong>Status:</strong> {governanceRequest.status}</p>
     {governanceRequest.decisionReason&&<p><strong>Decision note:</strong> {governanceRequest.decisionReason}</p>}
     <button type="button" disabled={governanceBusy} onClick={async()=>{setGovernanceBusy(true);setError("");try{const result=await getDocumentAuthorisationRequest(governanceRequest.id);setGovernanceRequest(result.request);setMessage("Authorisation status refreshed: "+result.request.status+".");}catch(err){setError(err?.message||"Unable to refresh authorisation status.");}finally{setGovernanceBusy(false);}}}>{governanceBusy?"Checking…":"Refresh authorisation status"}</button>
    </div>}
    {!authorisersLoading&&!authorisers.length&&!governanceRequest&&<p role="alert">No eligible authorising officer is currently available. Submission is blocked.</p>}
   </section>}
   <div className="form-grid" style={{marginTop:12}}>
    {spec?.fields.map(key=><div className={"form-field "+(multiField.has(key)?"form-field-wide":"")} key={key}>
     <label>{type==="INVOICE"&&key==="amount"?"Agreed funding claim amount":fieldLabel(key)}</label>
     {multiField.has(key)?<textarea rows={3} value={values[key]||""} onChange={event=>setField(key,event.target.value)} disabled={busy||Boolean(pendingIssue)||governanceFieldsLocked} required/>:key==="currency"?<select value={values[key]||"TZS"} onChange={event=>setField(key,event.target.value)} disabled={busy||Boolean(pendingIssue)||governanceFieldsLocked}><option value="TZS">TZS — Tanzanian shillings</option><option value="USD">USD — US dollars</option></select>:key==="classification"?<select value={values[key]||"Internal"} onChange={event=>setField(key,event.target.value)} disabled={busy||Boolean(pendingIssue)||governanceFieldsLocked}>{classificationOptions.map(option=><option key={option} value={option}>{option}</option>)}</select>:
      <input type={dateField.has(key)?"date":moneyField.has(key)?"number":"text"} min={moneyField.has(key)?"0":undefined} step={moneyField.has(key)?"0.01":undefined} value={values[key]||""} onChange={event=>setField(key,event.target.value)} disabled={busy||Boolean(pendingIssue)||governanceFieldsLocked} required/>}
    </div>)}
   </div>
   {(values.amount!==undefined||values.estimatedAmount!==undefined)&&<div className="panel" style={{marginTop:10,padding:12}}><strong>Amount in words</strong><p style={{margin:"5px 0"}}>{words||"Enter an amount to calculate its wording."}</p></div>}
   <div className="form-actions"><button type="submit" disabled={busy||!type||Boolean(pendingIssue)||authorisersLoading||governanceBusy||(requiresAuthorisation&&(!authorisingOfficerUid||!authorisers.length||(!governanceRequest&&false)||Boolean(governanceRequest&&governanceRequest.status!=="APPROVED"&&governanceRequest.status!=="REJECTED")))}>{busy?"Preparing…":"Review complete form"}</button><button type="button" className="secondary-button" onClick={async()=>{const link=window.location.origin+window.location.pathname+window.location.search+"#/documents/"+type.toLowerCase().replaceAll("_","-");try{await navigator.clipboard.writeText(link);setMessage("Direct form link copied: "+link);}catch{setError("Clipboard access is unavailable. Copy this link manually: "+link);}}}>Copy link</button></div>
  </form>
  {message&&<div className="success-message action-feedback" role="status">{message}</div>}
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
  {pendingIssue&&<div className="auth-message" style={{marginTop:10}}><strong>PDF archive pending</strong><p>Reference: {pendingIssue.result.reference}. The number is reserved and the record is not marked issued until the PDF is archived.</p><button type="button" disabled={busy} onClick={()=>archivePending(pendingIssue)}>{busy?"Archiving…":"Retry PDF archive"}</button></div>}
  {issued&&<div className="auth-message" style={{marginTop:10}}><strong>Issued record</strong><p>Reference: {issued.reference}</p><p>Status: {issued.status}</p><p>Verification URL: {issued.verificationUrl}</p><p>Approval: {issued.approvalStatus||"PENDING"}</p>{issued.authorisation&&<><p>Authorising officer: {issued.authorisation.authorisingOfficerName} — {issued.authorisation.authorisingOfficerRole}</p><p>Authorised at: {issued.authorisation.authorisedAt?new Date(issued.authorisation.authorisedAt).toLocaleString("en-GB"):"Recorded"}</p></>}{issued.fileId&&<button type="button" disabled={busy} onClick={async()=>{setBusy(true);setError("");try{const pdf=await downloadLifecycleDocument(issued.documentId,issued.fileId);if(!pdf?.bytes?.length)throw new Error("The archived PDF is empty.");downloadIssuedPdf(pdf.bytes,issued.reference);}catch(err){setError(err?.message||"The archived PDF could not be downloaded.");}finally{setBusy(false);}}}>Download issued PDF</button>}{issued.workbookFileId&&<button type="button" disabled={busy} onClick={async()=>{setBusy(true);setError("");try{const workbook=await downloadLifecycleDocument(issued.documentId,issued.workbookFileId);if(!workbook?.bytes?.length)throw new Error("The archived Excel workbook is empty.");downloadIssuedWorkbook(workbook.bytes,issued.reference);}catch(err){setError(err?.message||"The archived Excel workbook could not be downloaded.");}finally{setBusy(false);}}}>Download archived Excel workbook</button>}{issued.status!=="VOID"&&<div className="form-actions"><button type="button" disabled={busy||issued.approvalStatus==="APPROVED"} onClick={approveIssued}>{busy?"Saving…":"Approve document"}</button><input aria-label="Reason for voiding document" value={voidReason} onChange={event=>setVoidReason(event.target.value)} placeholder="Reason required to void" /><button type="button" disabled={busy||!voidReason.trim()} onClick={voidIssued}>Void document</button></div>}</div>}
 </section>}
 {externalDeliveryEnabled&&environmentDeclared&&<section className="panel" style={{marginBottom:14}}>
  <span className="eyebrow">EXTERNAL FORM DELIVERY</span>
  <h3 style={{margin:"5px 0"}}>External signature tracker</h3>
  <p className="panel-description">Monitor recipient completion, resend an active invitation, or revoke access. Signed documents remain linked to their original IRPA document record.</p>
  {externalShareUrl&&<div className="auth-message"><strong>Tracked recipient link</strong><p>{externalShareUrl}</p><div className="form-actions"><button type="button" disabled={externalDeliveryBusy} onClick={async()=>{try{await navigator.clipboard.writeText(externalShareUrl);setMessage("External signature link copied.");}catch{setError("Clipboard unavailable. Copy the displayed link manually.");}}}>Copy link</button>{externalWhatsappUrl&&<a href={externalWhatsappUrl} target="_blank" rel="noreferrer">Share via WhatsApp</a>}</div></div>}
  <div className="form-actions"><button type="button" className="secondary-button" disabled={externalDeliveryBusy} onClick={async()=>{setExternalDeliveryBusy(true);try{const result=await listExternalFormDeliveries();setExternalDeliveries(result.deliveries||[]);if(isExecutiveDirector){const pending=await listPendingExternalFormAuthorisations();setPendingExternalAuthorisations(pending.deliveries||[]);}setError("");}catch(err){setError(err?.message||"Unable to refresh external signature deliveries.");}finally{setExternalDeliveryBusy(false);}}}>{externalDeliveryBusy?"Refreshing…":"Refresh delivery tracker"}</button></div>
  {isExecutiveDirector&&pendingExternalAuthorisations.length>0&&<div className="auth-message" style={{marginTop:12}}><strong>Pending ED authorisation</strong>{pendingExternalAuthorisations.map(item=><div key={item.id} style={{borderTop:"1px solid #d9e1dc",paddingTop:9,marginTop:9}}><p><strong>{item.documentTypeLabel||item.documentType}</strong> · {item.documentId}</p><p>Recipient: {item.assigneeName} ({item.assigneeEmail})</p><p>Closing date: {item.closingDate}</p><button type="button" disabled={externalDeliveryBusy} onClick={async()=>{setExternalDeliveryBusy(true);try{const sent=await authoriseExternalFormDelivery(item.id);setExternalShareUrl(sent.shareUrl||"");setExternalWhatsappUrl(sent.whatsappUrl||"");const [mine,pending]=await Promise.all([listExternalFormDeliveries(),listPendingExternalFormAuthorisations()]);setExternalDeliveries(mine.deliveries||[]);setPendingExternalAuthorisations(pending.deliveries||[]);setMessage("External delivery authorised and invitation sent.");}catch(err){setError(err?.message||"External delivery authorisation failed.");}finally{setExternalDeliveryBusy(false);}}}>Authorise and send</button></div>)}</div>}
  <div style={{marginTop:12}}><strong>Your external deliveries</strong>{externalDeliveries.length===0?<p className="panel-description">No external signature deliveries are recorded for your documents.</p>:externalDeliveries.map(item=><div key={item.id} className="auth-message" style={{marginTop:9}}><p><strong>{item.documentTypeLabel||item.documentType}</strong> · {item.documentId}</p><p>Recipient: {item.assigneeName} ({item.assigneeEmail})</p><p>Status: <strong>{item.status}</strong> · Closing date: {item.closingDate}</p>{item.note&&<p>Note: {item.note}</p>}{item.status==="Draft"&&<button type="button" disabled={externalDeliveryBusy} onClick={async()=>{setExternalDeliveryBusy(true);try{const sent=await sendExternalFormDelivery(item.id);setExternalShareUrl(sent.shareUrl||"");setExternalWhatsappUrl(sent.whatsappUrl||"");const result=await listExternalFormDeliveries();setExternalDeliveries(result.deliveries||[]);setMessage("External signature invitation sent.");}catch(err){setError(err?.message||"Unable to send external signature invitation.");}finally{setExternalDeliveryBusy(false);}}}>Send invitation</button>}{["Sent","Opened"].includes(item.status)&&<div className="form-actions"><button type="button" className="secondary-button" disabled={externalDeliveryBusy} onClick={async()=>{setExternalDeliveryBusy(true);try{const resent=await resendExternalFormDelivery(item.id);setExternalShareUrl(resent.shareUrl||"");setExternalWhatsappUrl(resent.whatsappUrl||"");const result=await listExternalFormDeliveries();setExternalDeliveries(result.deliveries||[]);setMessage("External signature invitation resent.");}catch(err){setError(err?.message||"Unable to resend invitation.");}finally{setExternalDeliveryBusy(false);}}}>Resend</button><button type="button" className="secondary-button" disabled={externalDeliveryBusy} onClick={async()=>{if(!window.confirm("Revoke this external signature link?"))return;setExternalDeliveryBusy(true);try{await revokeExternalFormDelivery(item.id);const result=await listExternalFormDeliveries();setExternalDeliveries(result.deliveries||[]);setMessage("External signature link revoked.");}catch(err){setError(err?.message||"Unable to revoke delivery.");}finally{setExternalDeliveryBusy(false);}}}>Revoke</button></div>}</div>)}</div>
 </section>}

 <InitiatorFormReview
  open={reviewOpen}
  title={spec?.label||"IRPA Document"}
  subtitle={requiresAuthorisation?"Review the complete document request and selected authorising officer before submission.":"Review the complete document details before issue."}
  fields={initiatorReviewFields}
  qrValue={reviewToken}
  busy={busy||governanceBusy}
  confirmLabel={requiresAuthorisation&&(!governanceRequest||governanceRequest.status==="REJECTED")?"Confirm and submit for authorisation":requiresAuthorisation?"Confirm and issue approved document":"Confirm and issue document"}
  onEdit={()=>setReviewOpen(false)}
  onConfirm={confirmSubmit}
 />
</>;
}
