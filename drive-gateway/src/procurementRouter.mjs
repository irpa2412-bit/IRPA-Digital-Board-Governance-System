const COLLECTIONS = Object.freeze({
  vendors: "procurementVendors",
  requests: "procurementRequests",
  quotations: "procurementQuotations",
  quotationHashes: "procurementQuotationHashes",
  scores: "procurementVendorScores",
  blacklist: "procurementVendorBlacklist",
  probation: "procurementVendorProbation",
  workflow: "workflowActions",
  financeTransactions: "financeTransactions",
  financeTrace: "financePaymentTrace"
});

const GOODS_SERVICES = [
  "Office Supplies & Stationery","ICT Equipment & Services","Furniture & Office Equipment",
  "Vehicles & Transport Services","Vehicle Maintenance & Spare Parts","Fuel & Lubricants",
  "Construction & Civil Works","Building Maintenance & Repairs","Water Infrastructure & Borehole Services",
  "Solar Energy & Electrical Services","Livestock & Veterinary Supplies","Animal Health Services",
  "Livestock Equipment & Infrastructure","Agricultural Inputs & Fodder",
  "Rangeland Restoration & Environmental Services","Tree Seedlings & Nursery Supplies",
  "Research & Consultancy Services","Training & Capacity Development","Travel & Accommodation Services",
  "Communication & Media Services","Printing & Branding Services","Security Services",
  "Cleaning & Sanitation Services","Professional & Legal Services","Insurance Services",
  "Financial & Audit Services","Events & Conference Services","Food & Catering Services",
  "Logistics & Freight Services","Others"
];
const DEPARTMENTS = [
  "Executive Office","Internal Oversight","Governance","Livestock Development",
  "Environment & Sustainable Rangeland Management","Finance & Administration","Human Resources",
  "Outreach","Community Development","Field Department","Operations"
];
const UNITS = {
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
const METHODS = {
  "Request for Quotations": {min:3,max:3,default:3},
  "Competitive Tender": {min:1,max:10,default:3},
  "Direct Procurement": {min:1,max:1,default:1},
  "Framework Contract": {min:1,max:1,default:1}
};
const PERFORMANCE_CRITERIA = [
  {key:"quality",label:"Quality / conformity of goods or services",max:2},
  {key:"delivery",label:"Timeliness of delivery / service completion",max:2},
  {key:"compliance",label:"Compliance with specifications, contract and IRPA requirements",max:2},
  {key:"value",label:"Price competitiveness / value for money",max:2},
  {key:"responsiveness",label:"Responsiveness and communication",max:1},
  {key:"documentation",label:"Documentation, invoicing and professional conduct",max:1}
];
const BLACKLIST_THRESHOLD = 6;
const BLACKLIST_REVIEW_MONTHS = 6;
const PROBATION_MONTHS = 3;
const PROBATION_MAX_ENGAGEMENTS = 2;
const TEAM_ROLES = new Set(["Procurement Officer","Procurement Manager","Procurement Team Member"]);
const clean = value => String(value ?? "").trim();
const safeId = value => /^[A-Za-z0-9_-]{1,160}$/.test(String(value || "")) ? String(value) : "";
const fail = (message,status=400,code="PROCUREMENT_REQUEST_INVALID") => Object.assign(new Error(message),{status,code});
const json = (data,status=200,headers={}) => Response.json(data,{status,headers});
const stamp = ctx => (ctx.clock?.() || new Date()).toISOString();
const uuid = ctx => String(ctx.id?.() || crypto.randomUUID()).replace(/-/g,"").toLowerCase();
const asDate = value => value?.toDate ? value.toDate() : value ? new Date(value) : null;
const monthAfter = (date,months) => { const d=new Date(date); d.setMonth(d.getMonth()+months); return d; };
const active = record => {
  if (!record) return false;
  const states=[record.status,record.employmentStatus,record.registrationStatus].filter(Boolean).map(x=>String(x).toLowerCase());
  return states.some(x=>["active","activated","approved"].includes(x));
};
const roleKey = value => clean(value).toLowerCase().replace(/[^a-z0-9]/g,"");
const isFinanceRole = value => {
  const key=roleKey(value);
  return key.startsWith("finance") || key.startsWith("account") ||
    ["accountant","directorfinanceadministration","directorfinanceandadministration","directoroffinanceadministration","directoroffinanceandadministration","dfa"].includes(key);
};
const isSupervisoryFinanceRole = value => ["executivedirector","directorinternaloversight","directorofinternaloversight","internaloversightdirector"].includes(roleKey(value));

async function actorFor(ctx,request) {
  const user=await ctx.authenticate(request);
  if(!user?.uid) throw fail("Authentication is required.",401,"AUTH_REQUIRED");
  const [employee,member]=await Promise.all([
    ctx.firestore.get("employees",user.uid),
    ctx.firestore.get("members",user.uid)
  ]);
  const employeeActive=active(employee), memberActive=active(member);
  const record=employeeActive?employee:memberActive?member:null;
  if(!record) throw fail("An active IRPA Employee or Member Register record is required.",403,"ACTIVE_REGISTER_REQUIRED");
  return {...record,uid:user.uid,email:user.email||record.email||"",displayName:record.name||record.fullName||user.email||user.uid,sourceCollection:employeeActive?"employees":"members"};
}
function isTeam(actor) {
  return TEAM_ROLES.has(actor.role) ||
    (actor.department==="Finance & Administration" && actor.unit==="Procurement Unit") ||
    actor.authorizationType==="administrator" || actor.role==="Administrator";
}
function requireTeam(actor) {
  if(!isTeam(actor)) throw fail("Procurement Team authorization is required.",403,"PROCUREMENT_TEAM_REQUIRED");
}
function requireProcurementManager(actor) {
  if(!(actor.role==="Procurement Manager" || actor.authorizationType==="administrator" || actor.role==="Administrator"))
    throw fail("Only the Procurement Manager or an authorised system administrator may approve vendor reinstatement.",403,"VENDOR_REINSTATEMENT_AUTHORITY_REQUIRED");
}
async function audit(ctx,actor,action,collection,recordId,details={}) {
  await ctx.audit.write("proc-"+uuid(ctx),{
    action,collection,recordId,details,
    actorUid:actor.uid,actorEmail:actor.email||null,actorName:actor.displayName,
    createdAt:stamp(ctx),source:"PROCUREMENT_GATEWAY"
  });
}
async function getRequest(ctx,id) {
  const record=await ctx.firestore.get(COLLECTIONS.requests,id);
  if(!record) throw fail("Procurement request not found.",404,"PROCUREMENT_REQUEST_NOT_FOUND");
  const quotes=await ctx.firestore.list(COLLECTIONS.quotations,"requestId",id,20);
  record.quotations=quotes.sort((a,b)=>Number(a.quotationNumber||0)-Number(b.quotationNumber||0));
  record.quotationCount=record.quotations.length;
  return record;
}
async function getVendor(ctx,id) {
  const vendor=await ctx.firestore.get(COLLECTIONS.vendors,id);
  if(!vendor) throw fail("Registered vendor / service provider not found.",404,"VENDOR_NOT_FOUND");
  return vendor;
}
function vendorClass(vendor) {
  if(vendor.status==="Blacklisted" || vendor.performanceStatus==="Blacklisted") return "Blacklisted";
  if(vendor.status==="Probation" || vendor.performanceStatus==="Probation") return "Probation";
  if(vendor.status==="Approved" || vendor.performanceStatus==="Active" || vendor.performanceStatus==="Eligible") return "Active";
  return "Not Commissioned";
}
function vendorEligible(vendor,{allowProbation=true}={}) {
  const classification=vendorClass(vendor);
  if(classification==="Blacklisted") throw fail("This vendor is blacklisted and cannot participate in new procurement.",403,"VENDOR_BLACKLISTED");
  if(classification!=="Active" && !(allowProbation && classification==="Probation"))
    throw fail("Only commissioned Active vendors or conditionally eligible Probation vendors may be selected.",403,"VENDOR_NOT_COMMISSIONED");
  if(classification==="Probation" && Number(vendor.probationEngagements||0)>=PROBATION_MAX_ENGAGEMENTS)
    throw fail("This vendor has reached the two-engagement probation limit.",403,"VENDOR_PROBATION_LIMIT");
}
function methodConfig(method) { return METHODS[method] || METHODS["Request for Quotations"]; }
function requireStatus(record,status,message) {
  if(record.status!==status) throw fail(message||"This procurement action is not open at the current workflow stage.",409,"PROCUREMENT_STAGE_CONFLICT");
}

function procurementMethodFromAuthorization(value) {
  const method=clean(value);
  if(["Open Tender","Competitive Tender"].includes(method)) return "Competitive Tender";
  if(["Competitive Quotations","Request for Quotations"].includes(method)) return "Request for Quotations";
  if(["Single Source (justification required)","Direct Procurement"].includes(method)) return "Direct Procurement";
  if(["Framework / Existing Contract","Framework Contract"].includes(method)) return "Framework Contract";
  return "Request for Quotations";
}
async function resolveApprovedFaf(ctx,reference,procurementAmount) {
  const ref=clean(reference);
  if(!ref) throw fail("Procurement authorization requires the originating approved Funds Availability Confirmation reference.",409,"PROCUREMENT_FAF_REFERENCE_REQUIRED");
  let rows=await ctx.firestore.list("staffFormWorkflowRequests","reference",ref,10);
  if(!rows.length){const byId=await ctx.firestore.get("staffFormWorkflowRequests",ref);if(byId)rows=[byId];}
  if(rows.length!==1) throw fail(rows.length?"The FAF reference is ambiguous. Use the exact unique system reference.":"The originating FAF could not be found in the authoritative staff-form register.",409,"PROCUREMENT_FAF_NOT_FOUND");
  const faf=rows[0],payload=faf.payload||{};
  const approved=["SIGNATURE_PENDING","APPROVED","COMPLETED"].includes(String(faf.status||"").toUpperCase()) &&
    String(faf.applicationStatus||"").toUpperCase()==="APPROVED" &&
    String(faf.financeStatus||"").toUpperCase()==="COMPLETED" && Boolean(faf.allAuthorisationsCompleteAt);
  if(faf.formType!=="FUNDS_AVAILABILITY_CONFIRMATION"||!approved)
    throw fail("Procurement cannot proceed until the FAF has Finance verification and final ED-office/delegated approval (Section C).",409,"PROCUREMENT_FAF_NOT_APPROVED");
  const budgetLineText=clean(payload.budgetLine||faf.budgetLine);
  const fundingSource=clean(payload.fundingSource||faf.fundingSource);
  if(!budgetLineText) throw fail("The approved FAF is missing its Finance-owned budget line selection.",409,"PROCUREMENT_BUDGET_LINE_REQUIRED");
  const budgetRows=await ctx.firestore.list("financeBudgets",undefined,undefined,100);
  const matches=budgetRows.filter(row=>{
    const state=String(row.status||"").toLowerCase();
    const source=clean(row.fundingSource||row.fund||"");
    const line=clean(row.costCentre||row.budgetLine||row.budgetLineCode||"");
    return line.toLowerCase()===budgetLineText.toLowerCase() &&
      (!fundingSource || source.toLowerCase()===fundingSource.toLowerCase()) &&
      ["board approved","active"].includes(state) &&
      String(row.recordOrigin||"PRODUCTION").toUpperCase()!=="TRIAL" &&
      row.trialData!==true && row.isTrial!==true;
  });
  if(matches.length!==1) throw fail(matches.length
    ?"The Finance Budget Register contains more than one matching approved budget line; select a more specific authoritative line in the FAF."
    :"The Finance Budget Register has no uniquely matching Board Approved / Active budget line for the FAF. Procurement initiation remains blocked.",
    409,matches.length?"PROCUREMENT_BUDGET_LINE_AMBIGUOUS":"PROCUREMENT_BUDGET_LINE_NOT_FOUND");
  const budget=matches[0];
  const budgetLineUid=clean(budget.budgetLineUid)||("IRPA-BL-"+String(budget.id).toUpperCase().replace(/[^A-Z0-9]/g,""));
  if(clean(faf.budgetLineUid||payload.budgetLineUid)&&clean(faf.budgetLineUid||payload.budgetLineUid)!==budgetLineUid)
    throw fail("The budget-line UID recorded on the FAF does not match the current authoritative Finance Budget Register entry.",409,"PROCUREMENT_BUDGET_LINE_UID_MISMATCH");
  const confirmedAmount=Number(payload.amount??faf.amount??NaN),availableBalance=Number(payload.availableBalance??faf.availableBalance??NaN),committedAmount=Number(payload.committedAmount??faf.committedAmount??0);
  if(!Number.isFinite(confirmedAmount)||confirmedAmount<=0||!Number.isFinite(availableBalance)||availableBalance<0||!Number.isFinite(committedAmount)||committedAmount<0)
    throw fail("The approved FAF is missing a valid confirmed amount, available balance or commitments figure.",409,"PROCUREMENT_FAF_FINANCIAL_POSITION_INCOMPLETE");
  if(!Number.isFinite(procurementAmount)||procurementAmount<=0||procurementAmount>confirmedAmount||procurementAmount>availableBalance)
    throw fail("The procurement estimate exceeds the approved FAF amount or available budget position.",409,"PROCUREMENT_FAF_INSUFFICIENT_FUNDS");
  return {id:String(faf.id||ref),reference:clean(faf.reference)||ref,budgetLineUid,budgetRecordId:budget.id,
    budgetReference:clean(budget.reference||budget.title||budget.id),confirmedAmount,availableBalance,committedAmount,
    currency:clean(payload.currency||faf.currency||budget.currency||"TZS"),fundingSource,budgetLine:budgetLineText,
    financeVerifiedAt:faf.financeFieldsCompletedAt||faf.financeVerificationCompletedAt||null,
    approvedAt:faf.allAuthorisationsCompleteAt||null};
}
async function materializeApprovedAuthorization(ctx,actor,authorizationId) {
  const id=safeId(authorizationId);
  if(!id) throw fail("A central procurement authorization ID is required.");
  const authorization=await ctx.firestore.get(COLLECTIONS.workflow,id);
  if(!authorization||authorization.workflowType!=="Authorization"||authorization.module!=="Authorization & Approvals"||
    authorization.status!=="Approved"||authorization.destinationPortal!=="Procurement Portal"||
    !["Procurement Authorization","Procurement Request","RFQ / Supplier Sourcing"].includes(authorization.requestCategory))
    throw fail("Only an approved Procurement Authorization / Request / RFQ workflow can generate a PR.",409,"PROCUREMENT_AUTHORIZATION_NOT_APPROVED");
  const decision=authorization.decisionRecord||{},approvedByUid=clean(decision.approverUid||authorization.approverUid);
  if(!isTeam(actor)&&approvedByUid!==actor.uid) throw fail("Only the approving officer or Procurement Team may materialize this approved authorization.",403,"PROCUREMENT_AUTHORIZATION_RECEIPT_FORBIDDEN");
  if(authorization.procurementRequestId) {
    const linked=await ctx.firestore.get(COLLECTIONS.requests,authorization.procurementRequestId);
    if(linked) return {request:linked,idempotent:true};
    throw fail("The authorization references a missing Procurement record; reconcile the link before retrying.",409,"PROCUREMENT_AUTHORIZATION_LINK_BROKEN");
  }
  const requestId="AUTH-"+id,existing=await ctx.firestore.get(COLLECTIONS.requests,requestId);
  if(existing) {
    await ctx.firestore.update(COLLECTIONS.workflow,id,{procurementRequestId:requestId,deliveryStatus:"RECEIVED",deliveredToPortal:"Procurement Portal",receivedByUid:actor.uid,receivedAt:stamp(ctx),updatedAt:stamp(ctx)});
    return {request:existing,idempotent:true};
  }
  const details=authorization.applicationDetails&&typeof authorization.applicationDetails==="object"?authorization.applicationDetails:{};
  const title=clean(authorization.title)||"Procurement Request",description=clean(details.specifications||authorization.requestedAction||authorization.justification);
  const department=clean(details.department||authorization.department),unit=clean(details.unit||authorization.unit);
  const estimatedAmount=Number(details.estimatedAmount??authorization.amount),currency=clean(details.currency||authorization.currency||"TZS");
  if(!description||!department||!unit||!Number.isFinite(estimatedAmount)||estimatedAmount<=0)
    throw fail("The approved procurement authorization is missing its description, department, unit or valid estimated amount.",409,"PROCUREMENT_AUTHORIZATION_DETAILS_INCOMPLETE");
  if(!DEPARTMENTS.includes(department)||!(UNITS[department]||[]).includes(unit))
    throw fail("The approved authorization contains a department/unit that is not in the current IRPA structure.",409,"PROCUREMENT_AUTHORIZATION_ORG_SCOPE_INVALID");
  const faf=await resolveApprovedFaf(ctx,details.originatingFafReference||authorization.originatingFafReference,estimatedAmount);
  if(clean(details.budgetLine)&&clean(details.budgetLine)!==faf.budgetLine)
    throw fail("The procurement form budget-line text does not match the Finance-verified FAF budget line.",409,"PROCUREMENT_FAF_BUDGET_LINE_MISMATCH");
  const method=procurementMethodFromAuthorization(details.procurementMethod),methodSettings=methodConfig(method);
  const requested=Number(details.quotationRequiredCount||methodSettings.default);
  const required=Math.max(methodSettings.min,Math.min(methodSettings.max,Number.isFinite(requested)?requested:methodSettings.default));
  const proposedVendorName=clean(details.supplierName);
  let vendor=null;
  if(proposedVendorName) {
    const matches=await ctx.firestore.list(COLLECTIONS.vendors,"name",proposedVendorName,5);
    if(matches.length>1) throw fail("The proposed supplier name matches multiple vendor records. Use a unique registered vendor.",409,"PROCUREMENT_VENDOR_NAME_AMBIGUOUS");
    vendor=matches[0]||null;if(vendor)vendorEligible(vendor);
  }
  const requestNumber=await ctx.firestore.nextNumber("requestNumber","IRPA-PREQ");
  const documentReference=await ctx.firestore.nextNumber("documentReference","IRPA-DOC");
  const prNumber=await ctx.firestore.nextNumber("prNumber","IRPA-PR");
  const now=stamp(ctx),record={
    id:requestId,requestNumber,documentReference,documentReferenceType:"Procurement Document",
    prNumber,prGeneratedAt:now,prGeneratedByUid:actor.uid,prGeneratedAutomatically:true,
    title,description,department,unit,estimatedAmount,currency,procurementMethod:method,quotationRequiredCount:required,
    vendorId:vendor?.id||null,vendorUid:vendor?.vendorUid||null,vendorName:vendor?.name||proposedVendorName||null,
    vendorNumber:vendor?.vendorNumber||vendor?.vendorRegistrationNumber||null,vendorRegistrationNumber:vendor?.vendorNumber||vendor?.vendorRegistrationNumber||null,
    vendorStatus:vendor?vendorClass(vendor):null,originatingAuthorizationId:id,
    originatingAuthorizationReference:clean(authorization.reference)||id,originatingFafId:faf.id,originatingFafReference:faf.reference,
    budgetLineUid:faf.budgetLineUid,budgetLine:faf.budgetLine,fundingSource:faf.fundingSource,
    fafFinancialPosition:{confirmedAmount:faf.confirmedAmount,availableBalance:faf.availableBalance,committedAmount:faf.committedAmount,currency:faf.currency,financeVerifiedAt:faf.financeVerifiedAt,approvedAt:faf.approvedAt,budgetRecordId:faf.budgetRecordId,budgetReference:faf.budgetReference},
    centralAuthorizationStatus:"Approved",centralAuthorizationApprovedByUid:approvedByUid,
    centralAuthorizationApprovedByName:clean(decision.approverName||authorization.approverName),
    centralAuthorizationApprovedAt:authorization.approvedAt||decision.recordedAt||now,
    status:"Quotations Required",authorizationStage:"QUOTATIONS",authorizationStatus:"Approved",
    quotationCount:0,requestedByUid:clean(authorization.requestedByUid),requestedByEmail:clean(authorization.requestedByEmail),
    requestedByName:clean(authorization.requestedByName),createdAt:now,updatedAt:now,destinationPortal:"Procurement Portal",recordOrigin:"PRODUCTION"
  };
  await ctx.firestore.create(COLLECTIONS.requests,requestId,record);
  await ctx.firestore.update(COLLECTIONS.workflow,id,{procurementRequestId:requestId,procurementPrNumber:prNumber,deliveryStatus:"RECEIVED",
    deliveredToPortal:"Procurement Portal",receivedByUid:actor.uid,receivedByName:actor.displayName,receivedAt:now,updatedAt:now});
  await audit(ctx,actor,"PROCUREMENT_AUTHORIZATION_PR_GENERATED",COLLECTIONS.requests,requestId,{prNumber,requestNumber,
    authorizationId:id,authorizationReference:record.originatingAuthorizationReference,fafId:faf.id,fafReference:faf.reference,
    budgetLineUid:faf.budgetLineUid,approvedByUid});
  return {request:record,idempotent:false};
}

async function sendProcurementFinanceHandoff(ctx,actor,id) {
  const record=await getRequest(ctx,id);
  if(record.status==="Sent to Finance"&&record.financeTransactionId)
    return {financeTransactionId:record.financeTransactionId,financeArchiveUidLink:record.financeArchiveUidLink||null,idempotent:true};
  requireStatus(record,"Finance Handoff");
  if(!record.prNumber||!record.poNumber||!record.authorizedByUid||!record.authorizedAt||!record.selectedQuotationNumber)
    throw fail("Finance handoff requires the generated PR, selected evaluated quotation, generated PO and independent PO authorization.");
  const vendor=record.vendorId?await getVendor(ctx,record.vendorId):null;
  if(!vendor) throw fail("Finance handoff is missing the selected registered supplier.");
  vendorEligible(vendor);
  const required=Number(record.quotationRequiredCount||methodConfig(record.procurementMethod).default);
  if(record.quotations.length!==required) throw fail("Finance handoff requires all "+required+" registered quotations/tender documents.");
  if(!record.deliveryNote?.fileId||record.deliveryNote.verificationStatus!=="Approved") throw fail("Finance handoff requires an approved delivery note.");
  if(!record.invoice?.fileId||record.invoice.verificationStatus!=="Approved") throw fail("Finance handoff requires an approved invoice.");
  if(!record.originatingFafId||!record.budgetLineUid) throw fail("Finance handoff requires the linked approved FAF and canonical Budget Line UID.");
  const transactionId="PROC-"+id,now=stamp(ctx),existingTransaction=await ctx.firestore.get(COLLECTIONS.financeTransactions,transactionId);
  if(existingTransaction&&existingTransaction.procurementRequestId!==id) throw fail("Finance transaction reference collision detected.",409,"FINANCE_REFERENCE_COLLISION");
  const evidence=[
    ...record.quotations.map((q,i)=>({key:"quotation-"+(i+1),fileId:q.fileId,fileName:q.fileName,fileHash:q.fileHash,vendorUid:q.vendorUid,vendorNumber:q.vendorNumber,vendorName:q.vendorName})),
    {key:"delivery-note",fileId:record.deliveryNote.fileId,fileName:record.deliveryNote.fileName},
    {key:"invoice",fileId:record.invoice.fileId,fileName:record.invoice.fileName}
  ];
  const financeArchiveUidLink=record.procurementArchiveUidLink||record.deliveryNote.archiveUidLink||null;
  const transaction={
    title:"Procurement Payment — "+record.title,reference:record.poNumber,amount:Number(record.estimatedAmount||0),currency:record.currency||"TZS",
    date:now.slice(0,10),description:"Procurement payment request. Evidence package: "+record.requestNumber+"; PR "+record.prNumber+"; PO "+record.poNumber+".",
    payee:record.vendorName,transactionType:"Procurement Payment",costCentre:record.department,procurementRequestId:id,
    procurementInitiatorUid:record.poInitiatorUid||record.requestedByUid,poInitiatorUid:record.poInitiatorUid||null,
    poInitiatorGrantId:record.poInitiatorGrantId||null,poInitiatorRuleVersion:record.poInitiatorRuleVersion||null,
    poStageApproverUids:[record.authorizedByUid||record.approverUid].filter(Boolean),
    procurementRequestNumber:record.requestNumber,procurementPrNumber:record.prNumber,procurementPoNumber:record.poNumber,
    procurementEvidence:{quotations:record.quotations,deliveryNote:record.deliveryNote,invoice:record.invoice},
    financeArchiveUidLink,financeEvidence:evidence,sourceModule:"Procurement",
    budgetLineUid:record.budgetLineUid,originatingFafId:record.originatingFafId,
    originatingFafReference:record.originatingFafReference||null,originatingAuthorizationId:record.originatingAuthorizationId||null,
    status:"Pending Approval",workflowStage:"Payment Processing",createdByUid:actor.uid,
    createdAt:existingTransaction?.createdAt||now,updatedAt:now,recordOrigin:"PRODUCTION"
  };
  if(!existingTransaction) await ctx.firestore.create(COLLECTIONS.financeTransactions,transactionId,transaction);
  const traceId="FIN-TRACE-Procurement-"+id,existingTrace=await ctx.firestore.get(COLLECTIONS.financeTrace,traceId);
  const trace={
    traceReference:"IRPA-TRACE-"+(record.requestNumber||id),sourceModule:"Procurement",sourceRecordId:id,
    sourceReference:record.requestNumber||id,procurementRequestId:id,procurementRequestNumber:record.requestNumber||null,
    procurementPrNumber:record.prNumber||null,procurementPoNumber:record.poNumber||null,payee:transaction.payee,
    amount:Number(record.estimatedAmount||0),authorizationStatus:"Authorized",
    authorizationReference:record.originatingAuthorizationReference||record.requestNumber||null,
    authorizedByUid:record.authorizedByUid||record.centralAuthorizationApprovedByUid||record.approverUid||null,
    authorizedByName:record.authorizedByName||record.centralAuthorizationApprovedByName||null,
    authorizedByRole:record.authorizedByRole||null,authorizedAt:record.authorizedAt||record.centralAuthorizationApprovedAt||null,
    handoffStatus:"Handoff Received",paymentStatus:"Pending Authorization",workflowStage:"Payment Processing",
    financeTransactionId:transactionId,financeArchiveUidLink,evidenceCount:evidence.length,
    originatingFafId:record.originatingFafId,budgetLineUid:record.budgetLineUid,
    handedOffByUid:actor.uid,handedOffAt:now,createdAt:existingTrace?.createdAt||now,updatedAt:now
  };
  if(existingTrace) await ctx.firestore.update(COLLECTIONS.financeTrace,traceId,trace);
  else await ctx.firestore.create(COLLECTIONS.financeTrace,traceId,trace);
  await ctx.firestore.update(COLLECTIONS.requests,id,{
    status:"Sent to Finance",financeTransactionId:transactionId,financeStatus:"Pending Approval",
    financeArchiveUidLink,financeEvidence:evidence,sentToFinanceByUid:actor.uid,sentToFinanceAt:now,updatedAt:now
  });
  await audit(ctx,actor,"PROCUREMENT_SENT_TO_FINANCE",COLLECTIONS.requests,id,{financeTransactionId:transactionId,financeArchiveUidLink,evidenceCount:evidence.length,traceId});
  return {financeTransactionId:transactionId,financeArchiveUidLink,evidenceCount:evidence.length,idempotent:false};
}

async function enrichRecords(ctx,requests) {
  return Promise.all(requests.map(async record => {
    const quotes=await ctx.firestore.list(COLLECTIONS.quotations,"requestId",record.id,20).catch(()=>[]);
    return {...record,quotations:quotes.sort((a,b)=>Number(a.quotationNumber||0)-Number(b.quotationNumber||0)),quotationCount:quotes.length};
  }));
}

export async function handleProcurementRoute(request,ctx) {
  const headers=ctx.corsHeaders?.(request)||{};
  try {
    const url=new URL(request.url);
    const path=url.pathname.replace(/\/+$/,"")||"/";
    const method=request.method.toUpperCase();
    const actor=await actorFor(ctx,request);
    const body=method==="POST"?await request.json().catch(()=>({})):null;

    if(method==="GET" && path==="/api/procurement/records") {
      const team=isTeam(actor);
      const [vendors,rawRequests,blacklist,scores]=await Promise.all([
        ctx.firestore.list(COLLECTIONS.vendors,undefined,undefined,100),
        team?ctx.firestore.list(COLLECTIONS.requests,undefined,undefined,100):ctx.firestore.list(COLLECTIONS.requests,"requestedByUid",actor.uid,100),
        team?ctx.firestore.list(COLLECTIONS.blacklist,undefined,undefined,100):Promise.resolve([]),
        team?ctx.firestore.list(COLLECTIONS.scores,undefined,undefined,100):Promise.resolve([])
      ]);
      const effectiveVendors=vendors.map(v=>({...v,vendorUid:v.vendorUid||("IRPA-VUID-"+v.id),vendorNumber:v.vendorNumber||v.vendorRegistrationNumber||"",performanceStatus:vendorClass(v)}));
      return json({ok:true,vendors:effectiveVendors,requests:await enrichRecords(ctx,rawRequests),blacklist,scores},200,headers);
    }

    if(method==="GET" && path==="/api/procurement/authorization-deliveries") {
      requireTeam(actor);
      const rows=await ctx.firestore.list(COLLECTIONS.workflow,"destinationPortal","Procurement Portal",100);
      const accepted=["Procurement Authorization","Procurement Request","RFQ / Supplier Sourcing","Purchase Order Authorization","Contract / Agreement"];
      const deliveries=rows.filter(row=>row.workflowType==="Authorization" && row.status==="Approved" && accepted.includes(row.requestCategory))
        .sort((a,b)=>String(b.approvedAt||"").localeCompare(String(a.approvedAt||"")));
      return json({ok:true,deliveries},200,headers);
    }

    if(method==="GET" && path==="/api/procurement/finance/handoffs") {
      const roles=[actor.role,actor.position,actor.authorizationRole].filter(Boolean);
      if(!roles.some(role=>isFinanceRole(role)||isSupervisoryFinanceRole(role)) && !(actor.authorizationType==="administrator"||actor.role==="Administrator"))
        throw fail("An authorised Finance role or supervisory read-only authority is required.",403,"FINANCE_HANDOFF_ACCESS_REQUIRED");
      const requests=await ctx.firestore.list(COLLECTIONS.requests,undefined,undefined,100);
      const handoffs=requests.filter(row=>row.status==="Sent to Finance"||row.financeTransactionId||row.financeStatus);
      return json({ok:true,handoffs:await enrichRecords(ctx,handoffs)},200,headers);
    }

    if(method==="GET" && path.startsWith("/api/procurement/requests/")) {
      const id=safeId(path.split("/").pop());
      if(!id) throw fail("A valid procurement request ID is required.");
      const record=await getRequest(ctx,id);
      if(!isTeam(actor) && record.requestedByUid!==actor.uid) throw fail("You cannot access this procurement request.",403,"PROCUREMENT_REQUEST_ACCESS_DENIED");
      return json({ok:true,request:record},200,headers);
    }

    if(method==="GET" && path==="/api/procurement/vendor-scores") {
      requireTeam(actor);
      const vendorId=safeId(url.searchParams.get("vendorId"));
      if(!vendorId) throw fail("A vendor ID is required.");
      const rows=await ctx.firestore.list(COLLECTIONS.scores,"vendorId",vendorId,30);
      return json({ok:true,scores:rows},200,headers);
    }

    if(method==="POST" && path==="/api/procurement/vendors/migrate-identifiers") {
      requireTeam(actor);
      const existing=await ctx.firestore.list(COLLECTIONS.vendors,undefined,undefined,100);
      const migrated=[];
      for(const vendor of existing) {
        const patch={};
        const vendorUid=clean(vendor.vendorUid)||("IRPA-VUID-"+String(vendor.id).toUpperCase().replace(/[^A-Z0-9]/g,""));
        const vendorNumber=clean(vendor.vendorNumber||vendor.vendorRegistrationNumber) ||
          await ctx.firestore.nextNumber("vendorRegistrationNumber","IRPA-VSP");
        if(!vendor.vendorUid) patch.vendorUid=vendorUid;
        if(!vendor.vendorNumber) patch.vendorNumber=vendorNumber;
        if(!vendor.vendorRegistrationNumber) patch.vendorRegistrationNumber=vendorNumber;
        if(Object.keys(patch).length) {
          patch.updatedAt=stamp(ctx);
          await ctx.firestore.update(COLLECTIONS.vendors,vendor.id,patch);
          await audit(ctx,actor,"PROCUREMENT_VENDOR_IDENTIFIERS_MIGRATED",COLLECTIONS.vendors,vendor.id,{vendorUid:patch.vendorUid||vendor.vendorUid,vendorNumber:patch.vendorNumber||vendor.vendorNumber||vendor.vendorRegistrationNumber});
          migrated.push({id:vendor.id,vendorUid:patch.vendorUid||vendor.vendorUid,vendorNumber:patch.vendorNumber||vendor.vendorNumber||vendor.vendorRegistrationNumber});
        }
      }
      return json({ok:true,migratedCount:migrated.length,migrated},200,headers);
    }

    if(method==="POST" && path==="/api/procurement/vendors") {
      const name=clean(body?.name);
      if(!name) throw fail("Vendor / service provider name is required.");
      const serviceType=clean(body.serviceType),serviceTypeOther=clean(body.serviceTypeOther);
      if(!GOODS_SERVICES.includes(serviceType)) throw fail("Select a valid goods/service category.");
      if(serviceType==="Others" && !serviceTypeOther) throw fail("Clarify the Others service category.");
      const businessLocation=clean(body.businessLocation);
      const bankName=clean(body.bankName),bankBranch=clean(body.bankBranch),bankAccountName=clean(body.bankAccountName);
      const bankAccountNumber=clean(body.bankAccountNumber),bankAddress=clean(body.bankAddress),swiftCode=clean(body.swiftCode).toUpperCase();
      if(!businessLocation) throw fail("Vendor / service provider physical business location is compulsory.");
      if(!bankName||!bankBranch||!bankAccountName||!bankAccountNumber||!bankAddress||!swiftCode) throw fail("Complete the required supplier bank details.");
      if(!/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(swiftCode)) throw fail("Enter a valid SWIFT / BIC code (8 or 11 characters).");
      const existing=await ctx.firestore.list(COLLECTIONS.vendors,undefined,undefined,100);
      if(existing.some(v=>clean(v.name).toLowerCase()===name.toLowerCase())) throw fail("This vendor / service provider is already registered.",409,"VENDOR_DUPLICATE");
      const id=uuid(ctx);
      const vendorNumber=await ctx.firestore.nextNumber("vendorRegistrationNumber","IRPA-VSP");
      const vendorUid="IRPA-VUID-"+uuid(ctx).toUpperCase();
      const vendor={
        ...body,id,vendorUid,vendorNumber,vendorRegistrationNumber:vendorNumber,
        name,serviceType,serviceTypeOther:serviceType==="Others"?serviceTypeOther:"",
        businessLocation,bankName,bankBranch,bankAccountName,bankAccountNumber,bankAddress,swiftCode,
        status:"Pending Review",performanceStatus:"Not Yet Evaluated",
        registeredByUid:actor.uid,registeredByEmail:actor.email,registeredByName:actor.displayName,
        createdAt:stamp(ctx),updatedAt:stamp(ctx)
      };
      await ctx.firestore.create(COLLECTIONS.vendors,id,vendor);
      await audit(ctx,actor,"PROCUREMENT_VENDOR_REGISTERED",COLLECTIONS.vendors,id,{name,vendorUid,vendorNumber,businessLocation});
      return json({ok:true,id,vendorUid,vendorNumber,vendorRegistrationNumber:vendorNumber,status:vendor.status},201,headers);
    }

    if(method==="POST" && path==="/api/procurement/vendors/review") {
      requireTeam(actor);
      const vendorId=safeId(body?.vendorId),decision=clean(body?.decision);
      if(!vendorId||!["Approved","Rejected"].includes(decision)) throw fail("Select a vendor and a valid commissioning decision.");
      const vendor=await getVendor(ctx,vendorId);
      const now=stamp(ctx);
      const patch=decision==="Approved"
        ? {status:"Approved",commissionedAt:now,commissionedByUid:actor.uid,commissionedByName:actor.displayName,reviewedByUid:actor.uid,reviewedAt:now,updatedAt:now}
        : {status:"Rejected",reviewedByUid:actor.uid,reviewedAt:now,updatedAt:now};
      await ctx.firestore.update(COLLECTIONS.vendors,vendorId,patch);
      await audit(ctx,actor,"PROCUREMENT_VENDOR_COMMISSIONING_DECIDED",COLLECTIONS.vendors,vendorId,{decision,vendorUid:vendor.vendorUid||null});
      return json({ok:true,status:decision},200,headers);
    }

    if(method==="POST" && path==="/api/procurement/vendors/score") {
      requireTeam(actor);
      const vendorId=safeId(body?.vendorId),year=Number(body?.year),scores=body?.scores||{};
      if(!vendorId||!Number.isInteger(year)||year<2020||year>2100) throw fail("Enter a valid vendor and evaluation year.");
      const vendor=await getVendor(ctx,vendorId);
      const values={};let total=0;
      for(const criterion of PERFORMANCE_CRITERIA) {
        const score=Number(scores[criterion.key]);
        if(!Number.isFinite(score)||score<0||score>criterion.max) throw fail(criterion.label+" must be scored from 0 to "+criterion.max+".");
        values[criterion.key]=score;total+=score;
      }
      const scoreId=vendorId+"_"+year;
      const exists=await ctx.firestore.get(COLLECTIONS.scores,scoreId);
      if(exists) throw fail("An annual vendor performance score already exists for "+year+".",409,"VENDOR_SCORE_EXISTS");
      const blacklisted=total<BLACKLIST_THRESHOLD;
      const now=stamp(ctx);
      await ctx.firestore.create(COLLECTIONS.scores,scoreId,{
        vendorId,vendorUid:vendor.vendorUid||null,vendorNumber:vendor.vendorNumber||vendor.vendorRegistrationNumber||null,
        vendorName:vendor.name||"",year,scores:values,totalScore:total,maximumScore:10,threshold:BLACKLIST_THRESHOLD,
        performanceStatus:blacklisted?"Blacklisted":"Active",
        scoredByUid:actor.uid,scoredByName:actor.displayName,scoredAt:now,createdAt:now
      });
      if(blacklisted) {
        const blacklist={vendorId,vendorUid:vendor.vendorUid||null,vendorName:vendor.name||"",
          reason:"Annual vendor/service provider performance score below 6 points.",score:total,threshold:BLACKLIST_THRESHOLD,
          scoreYear:year,status:"Active",enteredByUid:actor.uid,enteredByName:actor.displayName,
          enteredAt:now,blacklistStartedAt:now,updatedAt:now};
        const existingBlacklist=await ctx.firestore.get(COLLECTIONS.blacklist,vendorId);
        if(existingBlacklist) await ctx.firestore.update(COLLECTIONS.blacklist,vendorId,blacklist);
        else await ctx.firestore.create(COLLECTIONS.blacklist,vendorId,blacklist);
        await ctx.firestore.update(COLLECTIONS.vendors,vendorId,{status:"Blacklisted",performanceStatus:"Blacklisted",blacklistScore:total,blacklistYear:year,blacklistStartedAt:now,updatedAt:now});
      } else {
        await ctx.firestore.update(COLLECTIONS.vendors,vendorId,{performanceScore:total,performanceScoreYear:year,performanceStatus:"Active",updatedAt:now});
      }
      await audit(ctx,actor,"PROCUREMENT_VENDOR_PERFORMANCE_SCORED",COLLECTIONS.scores,scoreId,{vendorId,year,totalScore:total,performanceStatus:blacklisted?"Blacklisted":"Active"});
      return json({ok:true,scoreId,totalScore:total,blacklisted},201,headers);
    }

    if(method==="POST" && path==="/api/procurement/vendors/reinstate") {
      requireTeam(actor); requireProcurementManager(actor);
      const vendorId=safeId(body?.vendorId),reason=clean(body?.reason);
      if(!vendorId||reason.length<12) throw fail("A vendor and a detailed reinstatement reason are required.");
      const vendor=await getVendor(ctx,vendorId);
      if(vendorClass(vendor)!=="Blacklisted") throw fail("Only a blacklisted vendor can be reinstated.",409,"VENDOR_NOT_BLACKLISTED");
      const started=asDate(vendor.blacklistStartedAt);
      if(!started || Date.now()-started.getTime()<BLACKLIST_REVIEW_MONTHS*30*24*60*60*1000)
        throw fail("The six-month blacklist review period has not elapsed; reinstatement is not yet available.",409,"VENDOR_REINSTATEMENT_TOO_EARLY");
      const now=stamp(ctx),ends=monthAfter(now,PROBATION_MONTHS).toISOString();
      await ctx.firestore.update(COLLECTIONS.vendors,vendorId,{
        status:"Probation",performanceStatus:"Probation",probationStartedAt:now,probationEndsAt:ends,probationEngagements:0,
        reinstatementReason:reason,reinstatementAuthorizedByUid:actor.uid,reinstatementAuthorizedByName:actor.displayName,
        reinstatementAuthorizedAt:now,updatedAt:now
      });
      const blacklist=await ctx.firestore.get(COLLECTIONS.blacklist,vendorId);
      if(blacklist) await ctx.firestore.update(COLLECTIONS.blacklist,vendorId,{status:"Reinstated to Probation",reinstatedAt:now,reinstatedByUid:actor.uid,reinstatementReason:reason,updatedAt:now});
      const probationId=vendorId+"_"+new Date(now).getFullYear();
      const probationRecord={vendorId,vendorUid:vendor.vendorUid||null,reason,startedAt:now,endsAt:ends,status:"Active",authorisedByUid:actor.uid,authorisedByName:actor.displayName,authorisedAt:now,createdAt:now};
      const oldProbation=await ctx.firestore.get(COLLECTIONS.probation,probationId);
      if(oldProbation) await ctx.firestore.update(COLLECTIONS.probation,probationId,probationRecord);
      else await ctx.firestore.create(COLLECTIONS.probation,probationId,probationRecord);
      await audit(ctx,actor,"PROCUREMENT_VENDOR_REINSTATED_TO_PROBATION",COLLECTIONS.vendors,vendorId,{reason,probationEndsAt:ends});
      return json({ok:true,status:"Probation",probationEndsAt:ends},200,headers);
    }

    if(method==="POST" && path==="/api/procurement/vendors/complete-probation") {
      requireTeam(actor); requireProcurementManager(actor);
      const vendorId=safeId(body?.vendorId),reason=clean(body?.reason);
      if(!vendorId||reason.length<12) throw fail("A vendor and a documented probation completion recommendation are required.");
      const vendor=await getVendor(ctx,vendorId);
      if(vendorClass(vendor)!=="Probation") throw fail("Only a vendor currently on probation can complete probation.",409,"VENDOR_NOT_ON_PROBATION");
      const started=asDate(vendor.probationStartedAt),nowDate=new Date(stamp(ctx));
      if(!started||nowDate<monthAfter(started,PROBATION_MONTHS)) throw fail("The three-month probation period has not elapsed.",409,"VENDOR_PROBATION_PERIOD_ACTIVE");
      const scores=await ctx.firestore.list(COLLECTIONS.scores,"vendorId",vendorId,30);
      const qualifies=scores.some(score=>Number(score.totalScore)>=BLACKLIST_THRESHOLD && asDate(score.scoredAt||score.createdAt) && asDate(score.scoredAt||score.createdAt)>=started);
      if(!qualifies) throw fail("Probation completion requires a recorded post-reinstatement annual score of at least 6/10.",409,"VENDOR_PROBATION_SCORE_REQUIRED");
      const now=stamp(ctx);
      await ctx.firestore.update(COLLECTIONS.vendors,vendorId,{
        status:"Approved",performanceStatus:"Active",probationCompletedAt:now,
        probationCompletedByUid:actor.uid,probationCompletedByName:actor.displayName,
        probationCompletionReason:reason,updatedAt:now
      });
      const probationId=vendorId+"_"+started.getFullYear();
      const probation=await ctx.firestore.get(COLLECTIONS.probation,probationId);
      if(probation) await ctx.firestore.update(COLLECTIONS.probation,probationId,{
        status:"Completed",completedAt:now,completedByUid:actor.uid,completionReason:reason,updatedAt:now
      });
      await audit(ctx,actor,"PROCUREMENT_VENDOR_PROBATION_COMPLETED",COLLECTIONS.vendors,vendorId,{reason,completedAt:now});
      return json({ok:true,status:"Active",completedAt:now},200,headers);
    }

    if(method==="POST" && path==="/api/procurement/requests") {
      const title=clean(body?.title),description=clean(body?.description);
      const department=clean(body?.department),unit=clean(body?.unit);
      const methodName=clean(body?.procurementMethod);
      if(!title||!description) throw fail("Procurement title and description are required.");
      if(!DEPARTMENTS.includes(department)||!(UNITS[department]||[]).includes(unit)) throw fail("Select a valid IRPA department and unit.");
      if(!METHODS[methodName]) throw fail("Select a valid procurement method.");
      const estimatedAmount=Number(body?.estimatedAmount);
      if(!Number.isFinite(estimatedAmount)||estimatedAmount<=0) throw fail("Enter a valid estimated procurement amount.");
      let preferredVendor=null;
      if(body?.vendorId) {
        preferredVendor=await getVendor(ctx,safeId(body.vendorId));
        vendorEligible(preferredVendor);
      }
      const required=Math.max(methodConfig(methodName).min,Math.min(methodConfig(methodName).max,Number(body?.quotationRequiredCount||methodConfig(methodName).default)));
      const id=uuid(ctx);
      const requestNumber=await ctx.firestore.nextNumber("requestNumber","IRPA-PREQ");
      const documentReference=await ctx.firestore.nextNumber("documentReference","IRPA-DOC");
      const now=stamp(ctx);
      const record={
        id,requestNumber,documentReference,documentReferenceType:"Procurement Document",
        title,description,department,unit,estimatedAmount,
        procurementMethod:methodName,quotationRequiredCount:required,
        vendorId:preferredVendor?.id||null,vendorUid:preferredVendor?.vendorUid||null,
        vendorName:preferredVendor?.name||null,vendorNumber:preferredVendor?.vendorNumber||preferredVendor?.vendorRegistrationNumber||null,
        vendorRegistrationNumber:preferredVendor?.vendorNumber||preferredVendor?.vendorRegistrationNumber||null,
        vendorStatus:preferredVendor?vendorClass(preferredVendor):null,
        originatingAuthorizationId:clean(body?.originatingAuthorizationId)||null,
        originatingAuthorizationReference:clean(body?.originatingAuthorizationReference)||null,
        originatingFafId:clean(body?.originatingFafId)||null,budgetLineUid:clean(body?.budgetLineUid)||null,
        status:"Pending Procurement Authorization",authorizationStage:"PROCUREMENT",
        quotationCount:0,requestedByUid:actor.uid,requestedByEmail:actor.email,requestedByName:actor.displayName,
        createdAt:now,updatedAt:now
      };
      await ctx.firestore.create(COLLECTIONS.requests,id,record);
      await audit(ctx,actor,"PROCUREMENT_REQUEST_CREATED",COLLECTIONS.requests,id,{requestNumber,department,unit,originatingAuthorizationId:record.originatingAuthorizationId});
      return json({ok:true,id,requestNumber,status:record.status},201,headers);
    }

    if(method==="POST" && path==="/api/procurement/requests/quotation") {
      const id=safeId(body?.requestId),number=Number(body?.quotationNumber);
      if(!id||!Number.isInteger(number)||number<1) throw fail("A procurement request and quotation number are required.");
      const record=await getRequest(ctx,id);
      if(record.requestedByUid!==actor.uid && !isTeam(actor)) throw fail("Only the requester or Procurement Team may upload quotation metadata.",403,"PROCUREMENT_QUOTATION_ACCESS_DENIED");
      requireStatus(record,"Quotations Required","Quotations can only be uploaded after the PR has been generated.");
      const required=Number(record.quotationRequiredCount||methodConfig(record.procurementMethod).default);
      if(number>required) throw fail("This procurement method requires "+required+" quotation document(s).");
      const vendorId=safeId(body?.vendorId);
      if(!vendorId) throw fail("Select a registered vendor for this quotation.");
      const vendor=await getVendor(ctx,vendorId); vendorEligible(vendor);
      const fileId=clean(body?.fileId),fileName=clean(body?.fileName),fileHash=clean(body?.fileHash).toLowerCase();
      if(!fileId||!fileName||!/^[a-f0-9]{64}$/.test(fileHash)) throw fail("Quotation file reference, name and SHA-256 hash are required.");
      const hash=await ctx.firestore.get(COLLECTIONS.quotationHashes,fileHash);
      if(hash && (hash.requestId!==id || Number(hash.quotationNumber)!==number))
        throw fail("DUPLICATE QUOTATION REJECTED: this document is already registered against another quotation.",409,"DUPLICATE_QUOTATION");
      const quoteId=id+"_"+String(number);
      const oldQuote=await ctx.firestore.get(COLLECTIONS.quotations,quoteId);
      if(oldQuote) {
        if(oldQuote.fileHash!==fileHash) throw fail("This quotation number already contains a different document.",409,"QUOTATION_SLOT_OCCUPIED");
        return json({ok:true,idempotent:true,quotation:oldQuote},200,headers);
      }
      const now=stamp(ctx);
      const quotation={
        id:quoteId,requestId:id,requestNumber:record.requestNumber,quotationNumber:number,
        vendorId,vendorUid:vendor.vendorUid||null,vendorNumber:vendor.vendorNumber||vendor.vendorRegistrationNumber||null,
        vendorName:vendor.name,serviceType:vendor.serviceType||null,
        fileId,fileName,fileHash,archiveUidLink:clean(body?.archiveUidLink)||null,
        archiveFolderId:clean(body?.archiveFolderId)||null,uploadedByUid:actor.uid,uploadedAt:now,status:"Registered"
      };
      if(!hash) await ctx.firestore.create(COLLECTIONS.quotationHashes,fileHash,{requestId:id,requestNumber:record.requestNumber,quotationNumber:number,fileHash,uploadedByUid:actor.uid,uploadedAt:now,status:"Registered"});
      await ctx.firestore.create(COLLECTIONS.quotations,quoteId,quotation);
      const quotes=await ctx.firestore.list(COLLECTIONS.quotations,"requestId",id,20);
      const count=quotes.length;
      const patch={quotationCount:count,updatedAt:now};
      if(count>=required) patch.status="Procurement Review";
      await ctx.firestore.update(COLLECTIONS.requests,id,patch);
      await audit(ctx,actor,"PROCUREMENT_QUOTATION_REGISTERED",COLLECTIONS.quotations,quoteId,{requestId:id,quotationNumber:number,vendorUid:quotation.vendorUid,fileHash});
      return json({ok:true,quotation,count,required,status:patch.status||record.status},201,headers);
    }

    if(method==="POST" && path==="/api/procurement/requests/review") {
      requireTeam(actor);
      const id=safeId(body?.requestId),decision=clean(body?.decision);
      if(!id||!["Approved","Rejected"].includes(decision)) throw fail("Select a procurement request and a valid review decision.");
      const record=await getRequest(ctx,id);
      requireStatus(record,"Procurement Review");
      const required=Number(record.quotationRequiredCount||methodConfig(record.procurementMethod).default);
      if(record.quotations.length!==required) throw fail("The required number of vendor quotations/tender documents must be present before review.");
      if(!record.prNumber) throw fail("The system-generated PR number is required before procurement review.");
      let selectedQuote=null,selectedVendor=null;
      if(decision==="Approved") {
        const selectedNumber=Number(body?.selectedQuotationNumber);
        selectedQuote=record.quotations.find(item=>Number(item.quotationNumber)===selectedNumber);
        if(!selectedQuote) throw fail("Select one of the registered PR quotations as the recommended supplier before approving the evaluation.");
        selectedVendor=await getVendor(ctx,selectedQuote.vendorId);
        vendorEligible(selectedVendor);
      }
      const now=stamp(ctx);
      const next=decision==="Approved"?"Pending Authorization":"Rejected";
      await ctx.firestore.update(COLLECTIONS.requests,id,{
        status:next,authorizationStage:decision==="Approved"?"PO":null,
        ...(selectedQuote?{
          selectedQuotationNumber:selectedQuote.quotationNumber,selectedQuotationId:selectedQuote.id,
          vendorId:selectedVendor.id,vendorUid:selectedVendor.vendorUid||null,
          vendorName:selectedVendor.name,vendorNumber:selectedVendor.vendorNumber||selectedVendor.vendorRegistrationNumber||null,
          vendorRegistrationNumber:selectedVendor.vendorNumber||selectedVendor.vendorRegistrationNumber||null,
          vendorStatus:vendorClass(selectedVendor)
        }:{}),
        procurementReviewDecision:decision,procurementReviewedByUid:actor.uid,
        procurementReviewedByName:actor.displayName,procurementReviewedAt:now,
        updatedAt:now
      });
      await audit(ctx,actor,"PROCUREMENT_REQUEST_REVIEWED",COLLECTIONS.requests,id,{decision,nextStatus:next});
      return json({ok:true,status:next},200,headers);
    }

    if(method==="POST" && path==="/api/procurement/authorization-deliveries/materialize") {
      const result=await materializeApprovedAuthorization(ctx,actor,body?.id);
      return json({ok:true,id:result.request.id,requestNumber:result.request.requestNumber,prNumber:result.request.prNumber,status:result.request.status,idempotent:result.idempotent},result.idempotent?200:201,headers);
    }

    if(method==="POST" && path==="/api/procurement/authorization-deliveries/ack") {
      requireTeam(actor);
      const id=safeId(body?.id);
      if(!id) throw fail("An authorization delivery ID is required.");
      const record=await ctx.firestore.get(COLLECTIONS.workflow,id);
      if(!record||record.workflowType!=="Authorization"||record.destinationPortal!=="Procurement Portal"||record.status!=="Approved")
        throw fail("Only an approved central procurement authorization can be acknowledged.",409,"PROCUREMENT_DELIVERY_NOT_APPROVED");
      const materialized=await materializeApprovedAuthorization(ctx,actor,id),now=stamp(ctx);
      if(record.deliveryStatus!=="RECEIVED") {
        await ctx.firestore.update(COLLECTIONS.workflow,id,{deliveryStatus:"RECEIVED",deliveredToPortal:"Procurement Portal",receivedByUid:actor.uid,receivedByName:actor.displayName,receivedAt:now,updatedAt:now});
        await audit(ctx,actor,"PROCUREMENT_AUTHORIZATION_DELIVERY_RECEIVED",COLLECTIONS.workflow,id,{reference:record.reference,requestCategory:record.requestCategory,procurementRequestId:materialized.request.id,prNumber:materialized.request.prNumber});
      }
      return json({ok:true,procurementRequestId:materialized.request.id,prNumber:materialized.request.prNumber,idempotent:materialized.idempotent},materialized.idempotent?200:201,headers);
    }

    if(method==="POST" && path==="/api/procurement/requests/evidence") {
      const id=safeId(body?.requestId),type=clean(body?.type);
      if(!id||!["deliveryNote","invoice"].includes(type)) throw fail("Select the procurement request and a supported evidence type.");
      const record=await getRequest(ctx,id);
      if(record.requestedByUid!==actor.uid) throw fail("Only the procurement requester may upload delivery notes and invoices.",403,"PROCUREMENT_EVIDENCE_ACCESS_DENIED");
      requireStatus(record,type==="deliveryNote"?"Delivery Note Required":"Invoice Required");
      const evidence={fileName:clean(body?.fileName),fileId:clean(body?.fileId),archiveUidLink:clean(body?.archiveUidLink)||null,uploadedByUid:actor.uid,uploadedAt:stamp(ctx),verificationStatus:"Pending"};
      if(!evidence.fileName||!evidence.fileId) throw fail("The uploaded evidence file reference is missing.");
      const next=type==="deliveryNote"?"Delivery Note Verification":"Invoice Verification";
      await ctx.firestore.update(COLLECTIONS.requests,id,{[type]:evidence,procurementArchiveUidLink:evidence.archiveUidLink||record.procurementArchiveUidLink||null,procurementArchiveFolderId:clean(body?.archiveFolderId)||record.procurementArchiveFolderId||null,status:next,updatedAt:stamp(ctx)});
      await audit(ctx,actor,"PROCUREMENT_"+type.toUpperCase()+"_UPLOADED",COLLECTIONS.requests,id,{fileId:evidence.fileId,verificationStatus:"Pending"});
      return json({ok:true,status:next},201,headers);
    }

    if(method==="POST" && path==="/api/procurement/requests/evidence/verify") {
      requireTeam(actor);
      const id=safeId(body?.requestId),type=clean(body?.type),decision=clean(body?.decision),notes=clean(body?.notes);
      if(!id||!["deliveryNote","invoice"].includes(type)||!["Approved","Rejected"].includes(decision)) throw fail("Select a request, evidence type and valid verification decision.");
      const record=await getRequest(ctx,id);
      requireStatus(record,type==="deliveryNote"?"Delivery Note Verification":"Invoice Verification");
      if(!record[type]?.fileId) throw fail("The required document has not been uploaded.");
      const next=type==="deliveryNote"?(decision==="Approved"?"Invoice Required":"Delivery Note Required"):(decision==="Approved"?"Finance Handoff":"Invoice Required");
      const evidence={...record[type],verificationStatus:decision,verificationNotes:notes,verifiedByUid:actor.uid,verifiedByName:actor.displayName,verifiedAt:stamp(ctx)};
      await ctx.firestore.update(COLLECTIONS.requests,id,{[type]:evidence,status:next,updatedAt:stamp(ctx)});
      await audit(ctx,actor,"PROCUREMENT_"+type.toUpperCase()+"_VERIFIED",COLLECTIONS.requests,id,{decision,nextStatus:next,notes});
      if(type==="invoice"&&decision==="Approved") {
        try {
          const handoff=await sendProcurementFinanceHandoff(ctx,actor,id);
          return json({ok:true,status:"Sent to Finance",financeHandoff:"COMPLETED",...handoff},200,headers);
        } catch(error) {
          return json({ok:true,status:"Finance Handoff",financeHandoff:"BLOCKED",handoffError:error?.message||"Finance handoff is waiting for an outstanding control."},200,headers);
        }
      }
      return json({ok:true,status:next},200,headers);
    }

    if(method==="POST" && path==="/api/procurement/requests/finance-handoff") {
      requireTeam(actor);
      const id=safeId(body?.requestId);
      if(!id) throw fail("A procurement request ID is required.");
      const handoff=await sendProcurementFinanceHandoff(ctx,actor,id);
      return json({ok:true,...handoff},handoff.idempotent?200:201,headers);
    }

    if(method==="POST" && path==="/api/procurement/requests/pr/register") {
      const id=safeId(body?.requestId);
      const record=await getRequest(ctx,id);
      if(record.prNumber) return json({ok:true,prNumber:record.prNumber,idempotent:true},200,headers);
      throw fail("PR numbers are generated automatically by the Gateway immediately after procurement authorization; manual PR registration is disabled.",409,"PR_AUTOMATIC_GENERATION_REQUIRED");
    }

    return json({ok:false,error:"Procurement route not found.",code:"NOT_FOUND"},404,headers);
  } catch(error) {
    const status=Number(error?.status)>=400&&Number(error?.status)<600?Number(error.status):500;
    return json({ok:false,error:String(error?.message||"Procurement Gateway request failed.").slice(0,240),code:String(error?.code||"PROCUREMENT_GATEWAY_FAILURE").slice(0,80)},status,headers);
  }
}
