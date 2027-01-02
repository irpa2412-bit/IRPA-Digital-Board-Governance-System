import { assertApproverEligible, assertInitiatorEligible, canInitiate, resolveApprovers, APPROVER_RULE_VERSION } from "./employeeRegisterApproverResolver.mjs";

// Expense and payment requests are typed records in financeTransactions; do not invent a parallel collection.
const FINANCE_COLLECTIONS = new Set(["financeTransactions","financeApprovals","financeReports","financeJournalBatches","financeBudgets","financeFunding","financeGrants","financeCommitments","financeChartOfAccounts","financePeriods","financeLedgerJournals","financeLedgerEntries","financePaymentMatches","financePaymentTrace","donorFunders","grantReportingObligations"]);
const clean = value => String(value ?? "").trim();
const safeId = value => /^[A-Za-z0-9_-]{1,160}$/.test(String(value || "")) ? String(value) : "";
const encode = value => value === null || value === undefined ? {nullValue:null}
  : typeof value === "boolean" ? {booleanValue:value}
  : typeof value === "number" ? {doubleValue:value}
  : Array.isArray(value) ? {arrayValue:{values:value.map(encode)}}
  : typeof value === "object" ? {mapValue:{fields:Object.fromEntries(Object.entries(value).map(([k,v])=>[k,encode(v)]))}}
  : {stringValue:String(value)};

export function createFinancialApprovalRouter(deps) {
  const { authenticateFirebaseRequest, getFirestoreAdminAccessToken, getFirestoreDocumentsByField,
    firestoreDocumentToPlain, getFirestoreDocument, updateFirestoreDocument, json, corsHeaders, fetchFn = fetch, now = () => Date.now() } = deps;
  const resolverDeps = {getFirestoreAdminAccessToken,getFirestoreDocument,getFirestoreDocumentsByField,firestoreDocumentToPlain};
  const financeRoleKey=value=>String(value||"").trim().toLowerCase().replace(/[^a-z0-9]/g,"");
  const financeStaffRole=value=>{
    const key=financeRoleKey(value);
    return key.startsWith("finance")||key.startsWith("account")||["accountant","directorfinanceadministration","directorfinanceandadministration","directoroffinanceadministration","directoroffinanceandadministration","dfa"].includes(key);
  };
  const supervisoryFinanceRole=value=>["executivedirector","directorinternaloversight","directorofinternaloversight","internaloversightdirector"].includes(financeRoleKey(value));
  const activeRegisterRecord=record=>{
    const statuses=[record?.status,record?.employmentStatus,record?.registrationStatus].filter(value=>value!==null&&value!==undefined&&String(value).trim()!=="").map(value=>String(value).trim().toLowerCase());
    if(statuses.some(value=>["inactive","suspended","former","terminated","archived","rejected"].includes(value)))return false;
    return statuses.some(value=>["active","activated","registered"].includes(value));
  };
  const registerRoles=record=>{
    const at=now(),current=record?.currentAppointment&&typeof record.currentAppointment==="object"?record.currentAppointment:null;
    const history=Array.isArray(record?.appointments)?record.appointments:[];
    const hasAppointmentEvidence=Boolean(current)||history.length>0;
    const appointmentIsCurrent=appointment=>{
      if(!appointment||typeof appointment!=="object")return false;
      const from=appointment.effectiveFrom||appointment.startDate||appointment.validFrom;
      const to=appointment.effectiveTo||appointment.endDate||appointment.validTo;
      const start=from?Date.parse(from):NaN,end=to?Date.parse(to):NaN;
      return Number.isFinite(start)&&start<=at&&(!Number.isFinite(end)||end>=at);
    };
    const roles=[];
    if(!hasAppointmentEvidence)roles.push(record?.role,record?.title,record?.position,record?.departmentalRole,record?.department,record?.unit,record?.unitName,...(Array.isArray(record?.roles)?record.roles:[]),...(Array.isArray(record?.assignedRoles)?record.assignedRoles:[]),...(Array.isArray(record?.selectedRoles)?record.selectedRoles:[]));
    if(current&&appointmentIsCurrent(current))roles.push(current.role,current.title,current.position,current.designation,current.department,current.unit,current.unitName,...(Array.isArray(current.roles)?current.roles:[]));
    for(const appointment of history)if(appointment?.current!==false&&appointmentIsCurrent(appointment))roles.push(appointment.role,appointment.title,appointment.position,appointment.designation,appointment.department,appointment.unit,appointment.unitName,...(Array.isArray(appointment.roles)?appointment.roles:[]));
    return [...new Set(roles.map(value=>clean(value)).filter(Boolean))];
  };
  async function audit(env,token,{actorUid,action,collection,recordId,initiatorUid,approverUid,authorityRole,delegated,edUid,delegationId,docType,grantId,ruleVersion,details={}}) {
    const id = "financial-authority-" + crypto.randomUUID();
    const fields = {actorUid,action,collection,recordId,initiatorUid:initiatorUid||null,approverUid:approverUid||null,authorityRole:authorityRole||null,delegated:delegated??null,edUid:edUid||null,delegationId:delegationId||grantId||null,docType,grantId:grantId||null,ruleVersion,details,createdAt:new Date().toISOString()};
    const url = "https://firestore.googleapis.com/v1/projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents/audit?documentId="+encodeURIComponent(id);
    const response = await fetchFn(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({fields:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,encode(v)]))})});
    if(!response.ok) throw Object.assign(new Error("Unable to persist the financial authority audit record."),{status:503,code:"FINANCIAL_AUTHORITY_AUDIT_FAILED"});
    return id;
  }
  async function patch(env,token,path,fields) {
    const encoded=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,encode(v)]));
    return updateFirestoreDocument(env,path,token,encoded,Object.keys(encoded));
  }
  async function assertSelectedProcurementVendor(record,recordId,env,token) {
    if(!clean(record.prNumber)||!Number.isInteger(Number(record.selectedQuotationNumber))||!clean(record.vendorId))
      throw Object.assign(new Error("PO authorization requires the generated PR, a selected registered quotation and its vendor."),{status:409,code:"PROCUREMENT_PO_SELECTION_REQUIRED"});
    const quotationId=clean(record.selectedQuotationId)||String(recordId||"")+"_"+String(Number(record.selectedQuotationNumber));
    const quotationRaw=await getFirestoreDocument(env,"procurementQuotations/"+quotationId,token);
    const quotation=quotationRaw?firestoreDocumentToPlain(quotationRaw)||{}:null;
    if(!quotation||String(quotation.requestId||"")!==String(recordId||"")||
      Number(quotation.quotationNumber)!==Number(record.selectedQuotationNumber)||
      String(quotation.vendorId||"")!==String(record.vendorId))
      throw Object.assign(new Error("The selected quotation is not a registered quotation for this PR and supplier."),{status:409,code:"PROCUREMENT_SELECTED_QUOTATION_INVALID"});
    const vendorRaw=await getFirestoreDocument(env,"procurementVendors/"+clean(record.vendorId),token);
    const vendor=vendorRaw?firestoreDocumentToPlain(vendorRaw)||{}:null;
    if(!vendor) throw Object.assign(new Error("The selected procurement vendor no longer exists."),{status:409,code:"PROCUREMENT_VENDOR_MISSING"});
    const classification=String(vendor.status||"").toLowerCase();
    const performance=String(vendor.performanceStatus||"").toLowerCase();
    if(classification==="blacklisted"||performance==="blacklisted")
      throw Object.assign(new Error("The selected supplier is blacklisted and cannot receive a Purchase Order."),{status:403,code:"PROCUREMENT_VENDOR_BLACKLISTED"});
    if(!["approved","probation"].includes(classification))
      throw Object.assign(new Error("The selected supplier is no longer commissioned."),{status:403,code:"PROCUREMENT_VENDOR_NOT_COMMISSIONED"});
    if(classification==="probation"&&Number(vendor.probationEngagements||0)>2)
      throw Object.assign(new Error("The probationary supplier has exceeded its two-engagement limit."),{status:403,code:"PROCUREMENT_VENDOR_PROBATION_LIMIT"});
    const quotationUid=clean(quotation.vendorUid),vendorUid=clean(vendor.vendorUid);
    if(quotationUid&&vendorUid&&quotationUid!==vendorUid)
      throw Object.assign(new Error("The quotation vendor UID does not match the current Vendor Register identity."),{status:409,code:"PROCUREMENT_VENDOR_UID_MISMATCH"});
    return {quotation,vendor};
  }
  return async function route(request,env,pathname) {
    const isFinance=pathname==="/api/finance/approval";
    const isFinancePortfolioAccess=pathname==="/api/finance/portfolio/access";
    const isProcurementApproval=pathname==="/api/procurement/po/approval";
    const isProcurementInitiation=pathname==="/api/procurement/po/initiate";
    const isProcurementApproverList=pathname==="/api/procurement/po/approvers";
    const isProcurementTasks=pathname==="/api/procurement/po/tasks";
    const isFinanceTasks=pathname==="/api/finance/approval/tasks";
    if(!isFinance&&!isFinancePortfolioAccess&&!isProcurementApproval&&!isProcurementInitiation&&!isProcurementApproverList&&!isProcurementTasks&&!isFinanceTasks)return null;
    const headers=corsHeaders(request);
    if(((isFinancePortfolioAccess||isProcurementApproverList||isProcurementTasks||isFinanceTasks)&&request.method!=="GET")||(!(isFinancePortfolioAccess||isProcurementApproverList||isProcurementTasks||isFinanceTasks)&&request.method!=="POST"))return json({ok:false,error:"Method not allowed."},405,headers);
    let claims;try{claims=await authenticateFirebaseRequest(request,env);}catch{return json({ok:false,error:"Authentication is required."},401,headers);}
    const uid=clean(claims?.user_id||claims?.uid);
    if(!uid)return json({ok:false,error:"Authentication is required."},401,headers);
    const body=request.method==="POST"?await request.json().catch(()=>({})):{};
    const token=await getFirestoreAdminAccessToken(env);
    if(isFinancePortfolioAccess){
      const registerRecords=[];
      for(const collection of ["employees","members"]){
        const byId=await getFirestoreDocument(env,collection+"/"+uid,token).catch(()=>null);
        const byUid=await getFirestoreDocumentsByField(env,collection,"uid",uid,token,5).catch(()=>[]);
        for(const raw of [byId,...(Array.isArray(byUid)?byUid:[])]){
          if(!raw)continue;
          const record=firestoreDocumentToPlain(raw)||{};
          const recordUid=clean(record.uid||String(raw.name||"").split("/").pop());
          if(recordUid!==uid||!activeRegisterRecord(record))continue;
          registerRecords.push({collection,roles:registerRoles(record)});
        }
      }
      const activeRoles=[...new Set(registerRecords.flatMap(item=>item.roles))];
      const supervisoryRoles=activeRoles.filter(supervisoryFinanceRole);
      let executiveDirectorHolder = false;
      if (typeof deps.verifyGatewaySigningAuthority === "function" && clean(claims?.email) && clean(claims?.token)) {
        try {
          const authority = await deps.verifyGatewaySigningAuthority(env,{
            uid,email:clean(claims.email).toLowerCase(),token:claims.token
          },"Executive Director");
          executiveDirectorHolder = authority?.verified === true &&
            authority?.current === true &&
            authority?.authorityRole === "Executive Director" &&
            authority?.authorityCapacity === "holder" &&
            Boolean(clean(authority?.authoritySourceRecordId));
        } catch (error) {
          if (![401,403].includes(Number(error?.status))) {
            return json({ok:false,allowed:false,financeStaff:false,error:"The current Executive Director office-holder authority could not be verified.",code:"ED_AUTHORITY_VERIFICATION_UNAVAILABLE"},503,headers);
          }
        }
      }
      if (executiveDirectorHolder) {
        return json({
          ok:true,allowed:true,financeStaff:false,readOnly:true,executiveDirectorHolder:true,
          roles:["Executive Director"],registerSources:[...new Set(registerRecords.filter(item=>item.roles.includes("Executive Director")).map(item=>item.collection))]
        },200,headers);
      }
      if(supervisoryRoles.length)return json({ok:true,allowed:true,financeStaff:false,readOnly:true,executiveDirectorHolder:false,roles:supervisoryRoles,registerSources:[...new Set(registerRecords.filter(item=>item.roles.some(supervisoryFinanceRole)).map(item=>item.collection))]},200,headers);
      const financeRoles=activeRoles.filter(financeStaffRole);
      if(financeRoles.length)return json({ok:true,allowed:true,financeStaff:true,readOnly:false,roles:financeRoles,registerSources:[...new Set(registerRecords.filter(item=>item.roles.some(financeStaffRole)).map(item=>item.collection))]},200,headers);
      return json({ok:false,allowed:false,financeStaff:false,error:"An active Finance role in the Employee Register or Member Register is required for Finance Portfolio access.",code:"FINANCE_REGISTER_ROLE_REQUIRED"},403,headers);
    }

    if(isProcurementApproverList){const candidates=await resolveApprovers({portal:"PROCUREMENT",docType:"PURCHASE_ORDER",requesterId:"",deps:resolverDeps,env});return json({ok:true,ruleVersion:APPROVER_RULE_VERSION,approvers:candidates},200,headers);}
    if(isProcurementTasks){
      const docs=[...(await getFirestoreDocumentsByField(env,"procurementRequests","status","Pending Procurement Authorization",token,500)),
        ...(await getFirestoreDocumentsByField(env,"procurementRequests","status","Pending Authorization",token,500))];
      const tasks=[];
      for(const raw of docs){const record=firestoreDocumentToPlain(raw)||{},id=String(raw?.name||"").split("/").pop()||String(record.id||"");if(!id)continue;
        const candidates=await resolveApprovers({portal:"PROCUREMENT",docType:"PURCHASE_ORDER",requesterId:clean(record.requestedByUid||record.initiatorUid),deps:resolverDeps,env,context:{initiatorUid:clean(record.requestedByUid||record.initiatorUid),financeApproverUids:[record.financeApproverUid].filter(Boolean)}});
        if(candidates.some(x=>x.uid===uid))tasks.push({...record,id,workerApprovalTask:true,docType:"PURCHASE_ORDER",approvalStage:record.status==="Pending Procurement Authorization"?"PROCUREMENT":"PURCHASE_ORDER",collection:"procurementRequests"});
      }
      return json({ok:true,tasks},200,headers);
    }
    if(isFinanceTasks){
      const tasks=[],seen=new Set(),statuses=["Pending Approval","Pending","Under Review","Submitted for Approval"];
      // One Firestore IN query per register replaces four status queries per
      // register. The resolver's Employee Register and delegation snapshots are
      // memoized for this Worker invocation, while each record keeps its own
      // separation-of-duties context and is independently evaluated.
      const resolverReadCache=new Map();
      const financeResolverDeps={
        ...resolverDeps,
        getFirestoreAdminAccessToken:async()=>token,
        getFirestoreDocumentsByField:(...args)=>{
          const cacheKey=JSON.stringify([args[1],args[2],args[3],args[5]??100]);
          if(!resolverReadCache.has(cacheKey))resolverReadCache.set(cacheKey,getFirestoreDocumentsByField(...args));
          return resolverReadCache.get(cacheKey);
        }
      };
      const collections=[...FINANCE_COLLECTIONS];
      const collectionResults=await Promise.all(collections.map(async collection=>{
        const docs=typeof deps.getFirestoreDocumentsByFieldIn==="function"
          ? await deps.getFirestoreDocumentsByFieldIn(env,collection,"status",statuses,token,500)
          : (await Promise.all(statuses.map(status=>getFirestoreDocumentsByField(env,collection,"status",status,token,500)))).flat();
        return [collection,docs];
      }));
      for(const [collection,docs] of collectionResults){
        for(const raw of docs){
          const record=firestoreDocumentToPlain(raw)||{};
          const id=String(raw?.name||"").split("/").pop()||String(record.id||"");
          if(!id||seen.has(collection+"/"+id)||String(record.recordOrigin||"PRODUCTION").toUpperCase()==="TRIAL")continue;
          const docType=clean(record.documentType||record.docType||(collection==="financeTransactions"&&/expense|claim/i.test(String(record.transactionType||record.type||record.category||""))?"EXPENSE_CLAIM":collection==="financeReports"?"DONOR_FINANCIAL_REPORT":collection==="financeJournalBatches"?"FINANCE_JOURNAL":collection==="financeBudgets"?"FINANCE_BUDGET":collection==="financeFunding"?"FUND_RELEASE":collection==="financeCommitments"?"FINANCE_COMMITMENT":collection==="financeGrants"||collection==="donorFunders"?"DONOR_FUNDER_CHANGE":collection==="grantReportingObligations"?"REPORTING_DEADLINE_EXCEPTION":collection==="financeChartOfAccounts"||collection==="financePeriods"||collection==="financeLedgerJournals"||collection==="financeLedgerEntries"?"ACCOUNTING_CONTROL_CHANGE":"PAYMENT_VOUCHER")).toUpperCase();
          const initiatorUid=clean(record.initiatorUid||record.createdByUid||record.submittedByUid||record.requestedByUid||record.ownerUid);
          const candidates=await resolveApprovers({portal:"FINANCE",docType,requesterId:initiatorUid,deps:financeResolverDeps,env,context:{initiatorUid,procurementInitiatorUid:record.sourceModule==="Procurement"?clean(record.poInitiatorUid||record.procurementInitiatorUid):"",poStageApproverUids:Array.isArray(record.poStageApproverUids)?record.poStageApproverUids:[record.authorizedByUid].filter(Boolean)}});
          if(candidates.some(x=>x.uid===uid)){seen.add(collection+"/"+id);tasks.push({...record,id,collection,docType,workerApprovalTask:true});}
        }
      }
      return json({ok:true,tasks},200,headers);
    }
    const recordId=safeId(body.recordId||body.requestId);
    if(!recordId)return json({ok:false,error:"A valid record reference is required."},400,headers);
    try {
      if(isFinance) {
        const collection=clean(body.collection),docType=clean(body.docType).toUpperCase(),decision=clean(body.decision).toLowerCase();
        if(!FINANCE_COLLECTIONS.has(collection)||!docType||!["submit","approve","reject","assign"].includes(decision))
          return json({ok:false,error:"Unsupported Finance approval operation."},400,headers);
        const raw=await getFirestoreDocument(env,collection+"/"+recordId,token);
        if(!raw)return json({ok:false,error:"Finance record not found."},404,headers);
        const record=firestoreDocumentToPlain(raw)||{};
        if(String(record.recordOrigin||"PRODUCTION").toUpperCase()==="TRIAL"||record.trialData===true||record.isTrial===true)
          return json({ok:false,error:"Trial records must use the isolated trial workflow."},409,headers);
        const initiatorUid=clean(record.initiatorUid||record.createdByUid||record.submittedByUid||record.requestedByUid||record.ownerUid);
        if(record.initiatorGrantId&&initiatorUid){const live=await canInitiate({portal:"FINANCE",docType,employeeId:initiatorUid,deps:resolverDeps,env});if(!live.allowed){await patch(env,token,collection+"/"+recordId,{reassignmentRequired:true,initiatorEligibilityStatus:"REASSIGNMENT_REQUIRED",initiatorEligibilityCheckedAt:new Date().toISOString()});return json({ok:false,error:"The original initiator is no longer eligible. The request is flagged for reassignment; it has not been deleted.",code:"INITIATOR_REASSIGNMENT_REQUIRED"},409,headers);}}
        if(!initiatorUid)return json({ok:false,error:"This legacy Finance record has no recorded initiator. It must be reconciled before it can be submitted or approved; no approver will be guessed.",code:"FINANCE_INITIATOR_MISSING"},409,headers);
        const context={initiatorUid,procurementInitiatorUid:record.sourceModule==="Procurement"?clean(record.poInitiatorUid||record.procurementInitiatorUid||record.requestedByUid):"",poStageApproverUids:Array.isArray(record.poStageApproverUids)?record.poStageApproverUids:[record.poStageApproverUid,record.authorizedByUid].filter(Boolean),financeApproverUids:[]};
        if(decision==="submit"){
          if(uid!==initiatorUid)return json({ok:false,error:"Only the recorded initiator may submit this Finance item for approval.",code:"FINANCE_INITIATOR_REQUIRED"},403,headers);
          if(!["Draft","Prospect","Open","Proposed"].includes(String(record.status||record.workflowStage||"")))return json({ok:false,error:"This Finance item is not in a submit-ready draft state.",code:"FINANCE_SUBMISSION_STAGE_CLOSED"},409,headers);
          const candidates=await resolveApprovers({portal:"FINANCE",docType,requesterId:initiatorUid,deps:resolverDeps,env,context});
          if(!candidates.length)return json({ok:false,error:"Submission blocked: no active Executive Director or valid, in-scope ED delegate is available to approve this item.",code:"NO_ELIGIBLE_ED_APPROVER"},409,headers);
          const now=new Date().toISOString();
          await patch(env,token,collection+"/"+recordId,{initiatorUid,createdByUid:record.createdByUid||initiatorUid,submittedByUid:uid,submittedAt:now,preApprovalStatus:record.status||record.workflowStage||"Draft",status:"Pending Approval",approvalStatus:"Pending Approval",workflowStage:"Pending Approval",eligibleApproverUids:candidates.map(x=>x.uid),approvalRuleVersion:APPROVER_RULE_VERSION,updatedAt:now});
          const auditId=await audit(env,token,{actorUid:uid,action:"FINANCE_SUBMITTED_FOR_APPROVAL",collection,recordId,initiatorUid,docType,ruleVersion:APPROVER_RULE_VERSION,details:{eligibleApproverUids:candidates.map(x=>x.uid)}});
          return json({ok:true,status:"Pending Approval",initiatorUid,eligibleApproverUids:candidates.map(x=>x.uid),ruleVersion:APPROVER_RULE_VERSION,auditId},200,headers);
        }
        const targetUid=decision==="assign"?clean(body.approverUid):uid;
        const eligible=await assertApproverEligible({portal:"FINANCE",docType,requesterId:initiatorUid,approverId:targetUid,deps:resolverDeps,env,context});
        if(decision==="assign") {
          await patch(env,token,collection+"/"+recordId,{assignedApproverUid:targetUid,assignedApproverGrantId:eligible.delegationId||null,assignedApproverAuthorityRole:eligible.authorityRole||"ED Delegate",assignedApproverDelegated:!!eligible.delegated,assignedApproverEdUid:eligible.edUid||null,assignedApproverRuleVersion:APPROVER_RULE_VERSION,assignedAt:new Date().toISOString(),assignedByUid:uid});
          const auditId=await audit(env,token,{actorUid:uid,action:"FINANCE_APPROVER_ASSIGNED",collection,recordId,initiatorUid,docType,grantId:eligible.delegationId,ruleVersion:APPROVER_RULE_VERSION,approverUid:targetUid,authorityRole:eligible.authorityRole,delegated:eligible.delegated,edUid:eligible.edUid||null,delegationId:eligible.delegationId||null,details:{approverUid:targetUid}});
          return json({ok:true,assignedApproverUid:targetUid,grantId:eligible.delegationId,ruleVersion:APPROVER_RULE_VERSION,auditId},200,headers);
        }
        const isExecutiveDirector=clean(eligible.authorityRole).toLowerCase().replace(/[^a-z]/g,"")==="executivedirector";
        const actingEdUid=isExecutiveDirector?uid:(eligible.edUid||null);
        if(!isExecutiveDirector&&record.assignedApproverUid&&record.assignedApproverUid!==uid)return json({ok:false,error:"Only the currently assigned approver may decide this record.",code:"ASSIGNED_APPROVER_REQUIRED"},403,headers);
        const expected=["Pending Approval","Pending","Under Review","Submitted for Approval"];
        if(!expected.includes(String(record.status||record.workflowStage||"")))return json({ok:false,error:"This Finance record is not awaiting approval.",code:"FINANCE_APPROVAL_STAGE_CLOSED"},409,headers);
        const now=new Date().toISOString();
        const preserveBusinessStatus=["donorFunders","grantReportingObligations","financePeriods","financeLedgerJournals","financeLedgerEntries"].includes(collection);
        const approvedStatus=collection==="financeBudgets"?"Board Approved":collection==="financeFunding"||collection==="financeCommitments"?"Committed":collection==="financeGrants"?"Application":collection==="financeChartOfAccounts"?"Active":"Approved";
        const next=decision==="approve"?(preserveBusinessStatus?String(record.preApprovalStatus||"Active"):approvedStatus):"Rejected";
        await patch(env,token,collection+"/"+recordId,{status:next,approvalStatus:decision==="approve"?"Approved":"Rejected",workflowStage:decision==="approve"?"Approved":"Rejected",approvedBy:uid,approvedByUid:uid,approvedAt:now,decision:next,updatedAt:now,lastApproverGrantId:eligible.delegationId||null,lastApproverAuthorityRole:eligible.authorityRole||"Executive Director",lastApproverDelegated:!!eligible.delegated,lastApproverEdUid:actingEdUid,lastApproverRuleVersion:APPROVER_RULE_VERSION,lastApproverDocType:docType,initiatorUid});
        if(record.sourceModule==="Procurement"&&record.procurementRequestId){await patch(env,token,"procurementRequests/"+safeId(record.procurementRequestId),{financeApproverUid:uid,financeApproverGrantId:eligible.delegationId||null,financeApproverRuleVersion:APPROVER_RULE_VERSION,financeApproverDocType:docType,financeApprovedAt:now});}
        const auditId=await audit(env,token,{actorUid:uid,action:"FINANCE_"+next.toUpperCase(),collection,recordId,initiatorUid,docType,grantId:eligible.delegationId,ruleVersion:APPROVER_RULE_VERSION,approverUid:uid,authorityRole:eligible.authorityRole,delegated:eligible.delegated,edUid:actingEdUid,delegationId:eligible.delegationId||null,details:{decision:next,initiatorUid,approverUid:uid,authorityRole:eligible.authorityRole,delegated:eligible.delegated,edUid:actingEdUid,delegationId:eligible.delegationId||null}});
        return json({ok:true,status:next,approverUid:uid,initiatorUid,grantId:eligible.delegationId,ruleVersion:APPROVER_RULE_VERSION,auditId},200,headers);
      }
      const raw=await getFirestoreDocument(env,"procurementRequests/"+recordId,token);
      if(!raw)return json({ok:false,error:"Procurement request not found."},404,headers);
      const record=firestoreDocumentToPlain(raw)||{};
      if(isProcurementApproval) {
        const isPrAuthorization=String(record.status)==="Pending Procurement Authorization";
        if(!isPrAuthorization&&String(record.status)!=="Pending Authorization")return json({ok:false,error:"Procurement or Purchase Order authorisation is not open.",code:"PO_APPROVAL_STAGE_CLOSED"},409,headers);
        const initiatorUid=clean(record.requestedByUid||record.initiatorUid);
        if(record.initiatorGrantId&&initiatorUid){const live=await canInitiate({portal:"PROCUREMENT",docType:"PURCHASE_ORDER",employeeId:initiatorUid,deps:resolverDeps,env});if(!live.allowed){await patch(env,token,"procurementRequests/"+recordId,{reassignmentRequired:true,initiatorEligibilityStatus:"REASSIGNMENT_REQUIRED",initiatorEligibilityCheckedAt:new Date().toISOString()});return json({ok:false,error:"The original initiator is no longer eligible. The request is flagged for reassignment; it has not been deleted.",code:"INITIATOR_REASSIGNMENT_REQUIRED"},409,headers);}}
        const financeApproverUids=[record.financeApproverUid,...(Array.isArray(record.financeApproverUids)?record.financeApproverUids:[])].filter(Boolean);
        const eligible=await assertApproverEligible({portal:"PROCUREMENT",docType:"PURCHASE_ORDER",requesterId:initiatorUid,approverId:uid,deps:resolverDeps,env,context:{initiatorUid,financeApproverUids}});
        // Resolve the registered supplier and selected quotation only after authority
        // checks, so unauthorised callers receive the correct denial without learning
        // whether a PO's vendor/quotation selection exists.
        if(!isPrAuthorization) await assertSelectedProcurementVendor(record,recordId,env,token);
        const now=new Date().toISOString();
        if(isPrAuthorization) {
          if(record.prNumber) return json({ok:true,status:"Quotations Required",prNumber:record.prNumber,idempotent:true},200,headers);
          const begin=await fetchFn("https://firestore.googleapis.com/v1/projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents:beginTransaction",{
            method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({options:{readWrite:{}}})
          });
          if(!begin.ok) throw Object.assign(new Error("Unable to begin the Purchase Requisition numbering transaction."),{status:503,code:"PR_COUNTER_BEGIN_FAILED"});
          const {transaction}=await begin.json();
          const counterPath="projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents/systemSettings/procurementCounters";
          const read=await fetchFn("https://firestore.googleapis.com/v1/projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents:batchGet",{
            method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({documents:[counterPath],transaction})
          });
          if(!read.ok) throw Object.assign(new Error("Unable to read the Purchase Requisition sequence."),{status:503,code:"PR_COUNTER_READ_FAILED"});
          const rows=await read.json(),found=rows.find(x=>x.found)?.found;
          const next=Number(found?.fields?.prNumber?.integerValue||0)+1;
          if(!Number.isSafeInteger(next)||next<1) throw Object.assign(new Error("Invalid Purchase Requisition sequence."),{status:503,code:"PR_COUNTER_INVALID"});
          const prNumber="IRPA-PR-"+new Date().getFullYear()+"-"+String(next).padStart(5,"0");
          const patchFields={
            prNumber:{stringValue:prNumber},prGeneratedAt:{timestampValue:now},prGeneratedByUid:{stringValue:uid},
            status:{stringValue:"Quotations Required"},authorizationStage:{stringValue:"QUOTATIONS"},
            procurementAuthorizationStatus:{stringValue:"Approved"},procurementAuthorizedByUid:{stringValue:uid},
            procurementAuthorizedByName:{stringValue:clean(claims.name||claims.email)},procurementAuthorizedAt:{timestampValue:now},
            approverUid:{stringValue:uid},authorizedByUid:{stringValue:uid},
            authorizedByName:{stringValue:clean(claims.name||claims.email)},authorizedAt:{timestampValue:now},
            authorizationStatus:{stringValue:"Approved"},poApproverGrantId:eligible.delegationId?{stringValue:eligible.delegationId}:{nullValue:null},
            poApproverAuthorityRole:{stringValue:eligible.authorityRole||"Executive Director"},
            poApproverDelegated:{booleanValue:!!eligible.delegated},poApproverEdUid:eligible.edUid?{stringValue:eligible.edUid}:{nullValue:null},
            poApproverRuleVersion:{stringValue:APPROVER_RULE_VERSION},poApproverDocType:{stringValue:"PURCHASE_ORDER"},
            initiatorUid:{stringValue:initiatorUid},updatedAt:{timestampValue:now}
          };
          const counterFields={prNumber:{integerValue:String(next)},updatedAt:{timestampValue:now}};
          const writes=[
            {update:{name:counterPath,fields:counterFields},updateMask:{fieldPaths:["prNumber","updatedAt"]},currentDocument:found?{updateTime:found.updateTime}:{exists:false}},
            {update:{name:"projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents/procurementRequests/"+recordId,fields:patchFields},currentDocument:{updateTime:raw.updateTime}}
          ];
          const committed=await fetchFn("https://firestore.googleapis.com/v1/projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents:commit",{
            method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({transaction,writes})
          });
          if(!committed.ok) throw Object.assign(new Error("Atomic PR generation failed; refresh and retry the authorization."),{status:409,code:"PR_GENERATION_CONFLICT"});
          const auditId=await audit(env,token,{actorUid:uid,action:"PROCUREMENT_AUTHORIZED_PR_GENERATED",collection:"procurementRequests",recordId,initiatorUid,docType:"PURCHASE_REQUISITION",grantId:eligible.delegationId,ruleVersion:APPROVER_RULE_VERSION,approverUid:uid,authorityRole:eligible.authorityRole,delegated:eligible.delegated,edUid:eligible.edUid||null,delegationId:eligible.delegationId||null,details:{prNumber,requestNumber:record.requestNumber||null,initiatorUid,approverUid:uid,authorizationStage:"PROCUREMENT"}});
          return json({ok:true,status:"Quotations Required",prNumber,approverUid:uid,initiatorUid,grantId:eligible.delegationId,ruleVersion:APPROVER_RULE_VERSION,auditId},200,headers);
        }
        await patch(env,token,"procurementRequests/"+recordId,{status:"PO Generation",authorizationStage:"PURCHASE_ORDER",approverUid:uid,authorizedByUid:uid,authorizedByName:clean(claims.name||claims.email),authorizedAt:now,authorizationStatus:"Approved",poApproverGrantId:eligible.delegationId||null,poApproverAuthorityRole:eligible.authorityRole||"Executive Director",poApproverDelegated:!!eligible.delegated,poApproverEdUid:eligible.edUid||null,poApproverRuleVersion:APPROVER_RULE_VERSION,poApproverDocType:"PURCHASE_ORDER",initiatorUid,updatedAt:now});
        const auditId=await audit(env,token,{actorUid:uid,action:"PROCUREMENT_PO_AUTHORIZED",collection:"procurementRequests",recordId,initiatorUid,docType:"PURCHASE_ORDER",grantId:eligible.delegationId,ruleVersion:APPROVER_RULE_VERSION,approverUid:uid,authorityRole:eligible.authorityRole,delegated:eligible.delegated,edUid:eligible.edUid||null,delegationId:eligible.delegationId||null,details:{initiatorUid,approverUid:uid,authorityRole:eligible.authorityRole,delegated:eligible.delegated,edUid:eligible.edUid||null,delegationId:eligible.delegationId||null}});
        return json({ok:true,status:"PO Generation",approverUid:uid,initiatorUid,grantId:eligible.delegationId,ruleVersion:APPROVER_RULE_VERSION,auditId},200,headers);
      }
      if(String(record.status)!=="PO Generation")return json({ok:false,error:"Purchase Order generation is not open.",code:"PO_INITIATION_STAGE_CLOSED"},409,headers);
      const initiator=await assertInitiatorEligible({portal:"PROCUREMENT",docType:"PURCHASE_ORDER",employeeId:uid,deps:resolverDeps,env});
      await assertSelectedProcurementVendor(record,recordId,env,token);
      const response=await fetchFn("https://firestore.googleapis.com/v1/projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents:beginTransaction",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({options:{readWrite:{}}})});
      if(!response.ok)throw new Error("Unable to begin the Purchase Order number transaction.");
      const {transaction}=await response.json();
      const counterPath="projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents/systemSettings/procurementCounters";
      const read=await fetchFn("https://firestore.googleapis.com/v1/projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents:batchGet",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({documents:[counterPath],transaction})});
      if(!read.ok)throw new Error("Unable to read the Purchase Order sequence.");
      const rows=await read.json(),found=rows.find(x=>x.found)?.found;
      const next=Number(found?.fields?.poNumber?.integerValue||0)+1;
      if(!Number.isSafeInteger(next)||next<1)throw new Error("Invalid Purchase Order sequence.");
      const poNumber="IRPA-PO-"+new Date().getFullYear()+"-"+String(next).padStart(5,"0");
      const now=new Date().toISOString();
      const counterFields={poNumber:{integerValue:String(next)},updatedAt:{timestampValue:now}};
      const recordFields={poNumber:{stringValue:poNumber},poGeneratedAt:{timestampValue:now},poGeneratedByUid:{stringValue:uid},poInitiatorUid:{stringValue:uid},poInitiatorGrantId:initiator.grantId?{stringValue:initiator.grantId}:{nullValue:null},poInitiatorRuleVersion:{stringValue:initiator.ruleVersion},status:{stringValue:"Delivery Note Required"},updatedAt:{timestampValue:now}};
      const writes=[{update:{name:counterPath,fields:counterFields},currentDocument:found?{updateTime:found.updateTime}:{exists:false}},{update:{name:"projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents/procurementRequests/"+recordId,fields:recordFields},currentDocument:{updateTime:raw.updateTime}}];
      const committed=await fetchFn("https://firestore.googleapis.com/v1/projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents:commit",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({transaction,writes})});
      if(!committed.ok)throw new Error("Atomic Purchase Order initiation failed. Retry after refreshing the request.");
      const auditId=await audit(env,token,{actorUid:uid,action:"PROCUREMENT_PO_INITIATED",collection:"procurementRequests",recordId,initiatorUid:uid,docType:"PURCHASE_ORDER",grantId:initiator.grantId,ruleVersion:initiator.ruleVersion,details:{poNumber}});
      return json({ok:true,poNumber,initiatorUid:uid,grantId:initiator.grantId,ruleVersion:initiator.ruleVersion,auditId},200,headers);
    } catch(error) {
      return json({ok:false,error:error?.message||"Financial authority check failed.",code:error?.code||"FINANCIAL_AUTHORITY_FAILED"},error?.status||403,headers);
    }
  };
}
