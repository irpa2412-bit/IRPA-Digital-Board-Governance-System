import React,{useEffect,useMemo,useState}from"react";
import{auth}from"../firebase/config";
import{getGoogleDriveGatewayUrl}from"../firebase/gatewayUrl";
import InitiatorFormReview from "../authorization/InitiatorFormReview.jsx";

const FORMS=[
 {value:"SALARY_REQUEST",label:"Salary / Payroll Payment"},
 {value:"SALARY_ADVANCE_REQUEST",label:"Salary Advance Request"},
 {value:"SPECIAL_LOAN_REQUEST",label:"Special Loan Request"},
 {value:"LEAVE_APPLICATION",label:"Staff Leave Application"},
 {value:"LEAVE_EXTENSION_REQUEST",label:"Leave Extension Request"},
 {value:"LEAVE_CANCELLATION_REQUEST",label:"Leave Cancellation Request"},
 {value:"RETURN_FROM_LEAVE_NOTICE",label:"Return from Leave / Resumption Notice"},
 {value:"ALLOWANCE_REQUEST",label:"Allowance Request"},
 {value:"PER_DIEM_REQUEST",label:"Per Diem Request"},
 {value:"REIMBURSEMENT_REQUEST",label:"Reimbursement / Expense Claim"},
 {value:"TRAVEL_EXPENSE_CLAIM",label:"Travel / Expense Claim"},
 {value:"EMERGENCY_LOAN_REQUEST",label:"Emergency Loan Request"},
 {value:"OTHER_EMPLOYEE_PAYMENT",label:"Other Employee Payment"},
 {value:"FUNDS_AVAILABILITY_CONFIRMATION",label:"Funds Availability Confirmation"}
];
const empty={amount:"",currency:"TZS",period:"",justification:"",supportingReference:"",recoveryMonths:"",monthlyRecovery:"",programme:"",budgetLine:"",fundingSource:"",urgencyJustification:"",paymentCategory:"",allowanceType:"",dutyStation:"",travelDates:"",expenseCategory:"",expenseDate:"",receiptReference:"",payee:"",payeeRelationship:"",loanPurpose:"",loanTerms:"",leaveType:"",leaveStartDate:"",leaveEndDate:"",workingDays:"",leaveBalance:"",handoverOfficer:"",handoverNotes:"",leaveReference:"",returnDate:""};
const blankStage=()=>({stageName:"",assigneeUid:"",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:new Date().toISOString().slice(0,10),effectiveTo:""});
export default function EmployeePayments({profile}){
 const[formType,setFormType]=useState(FORMS[0].value),[form,setForm]=useState(empty),[requests,setRequests]=useState([]),[employees,setEmployees]=useState([]),[config,setConfig]=useState(null),[stages,setStages]=useState([blankStage()]),[financeUid,setFinanceUid]=useState("");
 const[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(""),[message,setMessage]=useState(""),[reviewOpen,setReviewOpen]=useState(false);
 const selected=FORMS.find(x=>x.value===formType)||FORMS[0];
 async function api(path,method="GET",body){
  const user=auth.currentUser;if(!user)throw new Error("Authentication is required.");
  const token=await user.getIdToken();let sessionId="";try{sessionId=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
  const response=await fetch(getGoogleDriveGatewayUrl()+path,{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...(sessionId?{"x-irpa-access-session":sessionId}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result.ok!==true)throw new Error(result.error||"Staff-form workflow request failed.");
  return result;
 }
 async function load(){
  if(!profile?.uid)return;setLoading(true);setError("");
  try{
   const [mine,setup]=await Promise.all([api("/api/staff-form-workflow/requests"),api("/api/staff-form-workflow/config?formType="+encodeURIComponent(formType))]);
   setRequests(mine.requests||[]);setEmployees(setup.employees||[]);setConfig(setup.config||null);
   setStages(setup.config?.stages?.map(x=>({...x}))||[blankStage()]);setFinanceUid(setup.config?.financeAssigneeUid||"");
  }catch(e){setError(e.message||"Unable to load the staff-form workflow.");}
  finally{setLoading(false);}
 }
 useEffect(()=>{load()},[profile?.uid,formType]);
 const assigned=useMemo(()=>requests.filter(r=>r.assignedUid===profile?.uid),[requests,profile?.uid]);
 const own=useMemo(()=>requests.filter(r=>r.requesterUid===profile?.uid),[requests,profile?.uid]);
 const financeEmployees=employees.filter(p=>/finance|accountant/i.test(p.appointment||""));
 async function submit(e){e.preventDefault();setError("");setReviewOpen(true);}
 async function confirmSubmit(){setBusy(true);setError("");setMessage("");try{await api("/api/staff-form-workflow/requests","POST",{formType,payload:{...form,amount:form.amount?Number(form.amount):0,recoveryMonths:form.recoveryMonths?Number(form.recoveryMonths):null,monthlyRecovery:form.monthlyRecovery?Number(form.monthlyRecovery):null,workingDays:form.workingDays?Number(form.workingDays):null,leaveBalance:form.leaveBalance?Number(form.leaveBalance):null}});setForm(empty);setReviewOpen(false);setMessage("Application submitted. It is now assigned to the configured authorisation route.");await load();}catch(x){setError(x.message||"Submission failed.");}finally{setBusy(false);}}
 const isLeaveForm=formType.startsWith("LEAVE_")||formType==="RETURN_FROM_LEAVE_NOTICE";
 const reviewFields=[{name:"employee",label:"Employee",value:profile?.name||profile?.fullName||profile?.email||profile?.uid},{name:"employeeNumber",label:"Employee number",value:profile?.employeeNumber||"Not recorded"},{name:"formType",label:"Application form",value:selected.label},...Object.entries(form).filter(([key,value])=>String(value??"").trim()!=="").map(([key,value])=>({name:key,label:key.replace(/([A-Z])/g," $1").replace(/^./,x=>x.toUpperCase()),value}))];
 async function saveConfig(){
  setBusy(true);setError("");setMessage("");
  try{const normalized=stages.map(s=>({...s,formTypes:[formType]}));await api("/api/staff-form-workflow/config","PUT",{formType,stages:normalized,financeAssigneeUid:financeUid});setMessage("Approval route saved. It applies to future submissions; existing requests retain their route snapshot.");await load();}
  catch(x){setError(x.message||"Route configuration failed.");}finally{setBusy(false);}
 }
 async function decide(r,decision){
  const reason=decision==="APPROVE"?"":window.prompt(decision==="RETURN"?"Reason for returning this request:":"Reason for rejection:");
  if(reason===null)return;if(decision!=="APPROVE"&&!String(reason||"").trim()){setError("A reason is required.");return;}
  setBusy(true);setError("");
  try{await api("/api/staff-form-workflow/requests/"+encodeURIComponent(r.id)+"/decision","POST",{decision,reason:reason||""});setMessage("Approval decision recorded in the server-side audit trail.");await load();}
  catch(e){setError(e.message||"Decision could not be recorded.");}finally{setBusy(false);}
 }
 async function resubmit(r){setBusy(true);setError("");try{await api("/api/staff-form-workflow/requests/"+encodeURIComponent(r.id)+"/resubmit","POST",{});setMessage("Returned application resubmitted under the current route version.");await load();}catch(e){setError(e.message||"Resubmission failed.");}finally{setBusy(false);}}
 async function finance(r,decision){
  const transactionReference=decision==="COMPLETE"?window.prompt("Enter bank/payment transaction reference:",""):"";
  if(decision==="COMPLETE"&&!String(transactionReference||"").trim()){setError("A transaction reference is required to complete Finance processing.");return;}
  const reason=decision==="RETURN"?window.prompt("Reason for returning to requester:",""):"";
  if(decision==="RETURN"&&reason===null)return;
  setBusy(true);setError("");
  try{await api("/api/staff-form-workflow/requests/"+encodeURIComponent(r.id)+"/finance","POST",{decision,transactionReference,reason:reason||""});setMessage(decision==="COMPLETE"?"Finance processing completed and recorded.":"Finance returned the request.");await load();}
  catch(e){setError(e.message||"Finance action failed.");}finally{setBusy(false);}
 }
 const updateStage=(index,key,value)=>setStages(old=>old.map((s,i)=>i===index?{...s,[key]:value}:s));
 return <div className="page employee-payments-workflow">
  <div className="page-header"><div><h1>Staff Application Forms & Authorisation</h1><p>Controlled submission, sequential approval, immutable workflow history and post-authorisation Finance processing.</p></div></div>
  <div className="module-status"><strong>Employee profile</strong><span>{profile?.employeeNumber||"—"} · {profile?.name||profile?.email||"—"} · {profile?.uid||"Identity not verified"}</span></div>
  {message&&<div className="success-message" role="status">{message}</div>}{error&&<div className="error-message" role="alert">{error}</div>}
  <section className="panel"><img src="/assets/letterhead.svg" alt="IRPA institutional letterhead and logo" style={{display:"block",width:"100%",maxHeight:130,objectFit:"contain",objectPosition:"left center"}}/><h2>Standard staff forms</h2><p>Select the relevant staff form. Only the fields for that form are displayed. The complete application, including IRPA letterhead and draft review QR, is presented for editing before it enters the configured authorisation route.</p></section>
  <section className="panel"><h2>Submit an application</h2><form onSubmit={submit}><div className="form-grid">
   <div className="form-field"><label htmlFor="staff-form-type">Application form</label><select id="staff-form-type" value={formType} onChange={e=>setFormType(e.target.value)}>{FORMS.map(f=><option key={f.value} value={f.value}>{f.label}</option>)}</select></div>
   {!isLeaveForm&&<div className="form-field"><label htmlFor="staff-amount">Amount</label><input id="staff-amount" type="number" min="0.01" step="0.01" required value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})}/></div>}
   {!isLeaveForm&&<div className="form-field"><label htmlFor="staff-currency">Currency</label><select id="staff-currency" value={form.currency} onChange={e=>setForm({...form,currency:e.target.value})}><option>TZS</option><option>USD</option></select></div>}
   {!isLeaveForm&&<div className="form-field"><label htmlFor="staff-period">Period / claim date</label><input id="staff-period" required value={form.period} onChange={e=>setForm({...form,period:e.target.value})}/></div>}
   {isLeaveForm&&<><div className="form-field"><label>Leave category</label><select required value={form.leaveType} onChange={e=>setForm({...form,leaveType:e.target.value})}><option value="">Select leave type</option>{["Annual leave","Sick leave","Maternity leave","Paternity leave","Compassionate leave","Study leave","Unpaid leave","Special leave"].map(x=><option key={x}>{x}</option>)}</select></div><div className="form-field"><label>Leave start date</label><input type="date" required value={form.leaveStartDate} onChange={e=>setForm({...form,leaveStartDate:e.target.value})}/></div><div className="form-field"><label>Leave end date</label><input type="date" required value={form.leaveEndDate} onChange={e=>setForm({...form,leaveEndDate:e.target.value})}/></div><div className="form-field"><label>Working days requested</label><input type="number" min="1" required value={form.workingDays} onChange={e=>setForm({...form,workingDays:e.target.value})}/></div><div className="form-field"><label>Available leave balance (days)</label><input type="number" min="0" value={form.leaveBalance} onChange={e=>setForm({...form,leaveBalance:e.target.value})}/></div><div className="form-field"><label>Handover officer</label><input required value={form.handoverOfficer} onChange={e=>setForm({...form,handoverOfficer:e.target.value})}/></div><div className="form-field"><label>Handover / coverage notes</label><textarea value={form.handoverNotes} onChange={e=>setForm({...form,handoverNotes:e.target.value})}/></div>{formType==="LEAVE_CANCELLATION_REQUEST"&&<div className="form-field"><label>Original leave approval reference</label><input required value={form.leaveReference} onChange={e=>setForm({...form,leaveReference:e.target.value})}/></div>}{formType==="RETURN_FROM_LEAVE_NOTICE"&&<div className="form-field"><label>Actual return-to-duty date</label><input type="date" required value={form.returnDate} onChange={e=>setForm({...form,returnDate:e.target.value})}/></div>}</>}
   {formType==="SPECIAL_LOAN_REQUEST"&&<><div className="form-field"><label>Loan purpose</label><textarea required value={form.loanPurpose} onChange={e=>setForm({...form,loanPurpose:e.target.value})}/></div><div className="form-field"><label>Loan / recovery terms</label><textarea required value={form.loanTerms} onChange={e=>setForm({...form,loanTerms:e.target.value})}/></div><div className="form-field"><label>Repayment period (months)</label><input type="number" min="1" required value={form.recoveryMonths} onChange={e=>setForm({...form,recoveryMonths:e.target.value})}/></div><div className="form-field"><label>Monthly recovery amount</label><input type="number" min="0.01" step="0.01" required value={form.monthlyRecovery} onChange={e=>setForm({...form,monthlyRecovery:e.target.value})}/></div></>}
   {formType==="SALARY_ADVANCE_REQUEST"&&<><div className="form-field"><label>Recovery period (months)</label><input type="number" min="1" required value={form.recoveryMonths} onChange={e=>setForm({...form,recoveryMonths:e.target.value})}/></div><div className="form-field"><label>Monthly recovery amount</label><input type="number" min="0.01" step="0.01" required value={form.monthlyRecovery} onChange={e=>setForm({...form,monthlyRecovery:e.target.value})}/></div></>}
   {formType==="ALLOWANCE_REQUEST"&&<><div className="form-field"><label>Allowance category</label><select required value={form.allowanceType} onChange={e=>setForm({...form,allowanceType:e.target.value})}><option value="">Select category</option>{["Housing","Transport","Communication","Field","Other"].map(x=><option key={x}>{x}</option>)}</select></div><div className="form-field"><label>Payment category / entitlement basis</label><input required value={form.paymentCategory} onChange={e=>setForm({...form,paymentCategory:e.target.value})}/></div></>}
   {formType==="PER_DIEM_REQUEST"&&<><div className="form-field"><label>Duty station / destination</label><input required value={form.dutyStation} onChange={e=>setForm({...form,dutyStation:e.target.value})}/></div><div className="form-field"><label>Travel dates / period</label><input required value={form.travelDates} onChange={e=>setForm({...form,travelDates:e.target.value})}/></div></>}
   {(formType==="REIMBURSEMENT_REQUEST"||formType==="TRAVEL_EXPENSE_CLAIM")&&<><div className="form-field"><label>Expense category</label><input required value={form.expenseCategory} onChange={e=>setForm({...form,expenseCategory:e.target.value})}/></div><div className="form-field"><label>Expense date</label><input type="date" required value={form.expenseDate} onChange={e=>setForm({...form,expenseDate:e.target.value})}/></div><div className="form-field"><label>Receipt / evidence reference</label><input required value={form.receiptReference} onChange={e=>setForm({...form,receiptReference:e.target.value})}/></div></>}
   {formType==="OTHER_EMPLOYEE_PAYMENT"&&<><div className="form-field"><label>Payment category</label><input required value={form.paymentCategory} onChange={e=>setForm({...form,paymentCategory:e.target.value})}/></div><div className="form-field"><label>Payee / beneficiary</label><input required value={form.payee} onChange={e=>setForm({...form,payee:e.target.value})}/></div></>}
   {formType==="SALARY_REQUEST"&&<div className="form-field"><label>Payroll month / salary period</label><input required value={form.period} onChange={e=>setForm({...form,period:e.target.value})}/></div>}
   {formType==="FUNDS_AVAILABILITY_CONFIRMATION"&&<><div className="form-field"><label>Programme / activity</label><input required value={form.programme} onChange={e=>setForm({...form,programme:e.target.value})}/></div><div className="form-field"><label>Budget line</label><input required value={form.budgetLine} onChange={e=>setForm({...form,budgetLine:e.target.value})}/></div><div className="form-field"><label>Funding source</label><input required value={form.fundingSource} onChange={e=>setForm({...form,fundingSource:e.target.value})}/></div></>}
   {(formType==="EMERGENCY_LOAN_REQUEST"||formType==="SPECIAL_LOAN_REQUEST")&&<><div className="form-field"><label>Urgency justification</label><textarea required value={form.urgencyJustification} onChange={e=>setForm({...form,urgencyJustification:e.target.value})}/></div><div className="form-field"><label>Repayment period (months)</label><input type="number" min="1" required value={form.recoveryMonths} onChange={e=>setForm({...form,recoveryMonths:e.target.value})}/></div><div className="form-field"><label>Monthly recovery amount</label><input type="number" min="0.01" step="0.01" required value={form.monthlyRecovery} onChange={e=>setForm({...form,monthlyRecovery:e.target.value})}/></div></>}
   <div className="form-field" style={{gridColumn:"1/-1"}}><label htmlFor="staff-justification">Justification / details</label><textarea id="staff-justification" required rows="4" value={form.justification} onChange={e=>setForm({...form,justification:e.target.value})}/></div>
   <div className="form-field" style={{gridColumn:"1/-1"}}><label htmlFor="staff-supporting-reference">Supporting document reference</label><input id="staff-supporting-reference" value={form.supportingReference} onChange={e=>setForm({...form,supportingReference:e.target.value})}/></div>
  </div><button type="submit" disabled={busy||!config?.stages?.length}>{busy?"Preparing…":"Review complete form"}</button>{!config?.stages?.length&&<p role="status">This form is not yet configured for submission. Contact the Executive Director to configure its authorisation route.</p>}</form></section>
  <section className="panel"><h2>My pending authorisation tasks ({assigned.length})</h2>{assigned.map(r=><article className="card" key={r.id} style={{marginBottom:12,padding:12}}><strong>{FORMS.find(f=>f.value===r.formType)?.label||r.formType}</strong><p>{r.requesterName} · {r.payload?.currency} {Number(r.payload?.amount||0).toLocaleString()} · {r.status==="FINANCE_PENDING"?"Finance processing":(r.routeSnapshot?.stages?.[Number(r.currentStage)-1]?.stageName||("Approval stage "+r.currentStage))} · {r.routeSnapshot?.stages?.[Number(r.currentStage)-1]?.decisionType||"FINANCE"}</p><p>Status: {r.status}</p>{r.status==="FINANCE_PENDING"?<><button disabled={busy} onClick={()=>finance(r,"COMPLETE")}>Record payment / complete</button> <button className="secondary-button" disabled={busy} onClick={()=>finance(r,"RETURN")}>Return to requester</button></>:<><button disabled={busy} onClick={()=>decide(r,"APPROVE")}>Approve / advance</button> <button className="secondary-button" disabled={busy} onClick={()=>decide(r,"RETURN")}>Return</button> <button className="secondary-button" disabled={busy} onClick={()=>decide(r,"REJECT")}>Reject</button></>}{r.audit?.map((a,i)=><p key={i}>{a.event} · {a.actorUid} · {a.at}</p>)}</article>)}{!assigned.length&&!loading&&<p>No tasks are currently assigned to this profile.</p>}</section>
  <section className="panel"><h2>My applications ({own.length})</h2><div className="table-wrapper"><table><thead><tr><th>Form</th><th>Amount</th><th>Status</th><th>Assigned stage</th><th>History</th><th>Finance</th></tr></thead><tbody>{own.map(r=><tr key={r.id}><td>{FORMS.find(f=>f.value===r.formType)?.label||r.formType}</td><td>{r.payload?.currency} {Number(r.payload?.amount||0).toLocaleString()}</td><td>{r.status}</td><td>{r.currentStage||"—"}</td><td>{(r.audit||[]).map((a,i)=><div key={i}>{a.event} — {a.actorUid} — {a.at}</div>)}</td><td>{r.financeStatus||"Not ready"}{r.status==="RETURNED_TO_REQUESTER"&&<div><button type="button" className="secondary-button" disabled={busy} onClick={()=>resubmit(r)}>Resubmit</button></div>}</td></tr>)}{!own.length&&!loading&&<tr><td colSpan="6">No applications submitted.</td></tr>}</tbody></table></div></section>
  <InitiatorFormReview open={reviewOpen} title={selected.label} subtitle="IRPA staff application · complete form review before submission" fields={reviewFields} qrValue={"IRPA-DRAFT-STAFF-"+formType+"-"+(profile?.uid||"EMPLOYEE")} busy={busy} confirmLabel="Confirm and submit for authorisation" onEdit={()=>setReviewOpen(false)} onConfirm={confirmSubmit}/>
  {loading&&<p role="status">Loading staff-form workflow…</p>}
 </div>;
}
