import React,{useEffect,useMemo,useState}from"react";
import{auth}from"../firebase/config";
import{getGoogleDriveGatewayUrl}from"../firebase/gatewayUrl";

const FORMS=[
 {value:"SALARY_ADVANCE_REQUEST",label:"Salary Advance Request",url:"/staff-forms/salary-advance-request.html"},
 {value:"FUNDS_AVAILABILITY_CONFIRMATION",label:"Funds Availability Confirmation",url:"/staff-forms/funds-availability-confirmation.html"},
 {value:"EMERGENCY_LOAN_REQUEST",label:"Emergency Loan Request",url:"/staff-forms/emergency-loan-request.html"}
];
const empty={amount:"",currency:"TZS",period:"",justification:"",supportingReference:"",recoveryMonths:"",monthlyRecovery:"",programme:"",budgetLine:"",fundingSource:"",urgencyJustification:""};
const blankStage=()=>({stageName:"",assigneeUid:"",decisionType:"AUTHORISE",mandatory:true,effectiveFrom:new Date().toISOString().slice(0,10),effectiveTo:""});
export default function EmployeePayments({profile}){
 const[formType,setFormType]=useState(FORMS[0].value),[form,setForm]=useState(empty),[requests,setRequests]=useState([]),[employees,setEmployees]=useState([]),[config,setConfig]=useState(null),[stages,setStages]=useState([blankStage()]),[financeUid,setFinanceUid]=useState("");
 const[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(""),[message,setMessage]=useState("");
 const isED=[profile?.currentAppointment?.title,profile?.institutionalDesignation,profile?.position,profile?.role,...(Array.isArray(profile?.roles)?profile.roles:[])].some(value=>String(value||"").toLowerCase().replace(/[^a-z]/g,"")==="executivedirector");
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
 async function submit(e){
  e.preventDefault();setBusy(true);setError("");setMessage("");
  try{await api("/api/staff-form-workflow/requests","POST",{formType,payload:{...form,amount:Number(form.amount),recoveryMonths:form.recoveryMonths?Number(form.recoveryMonths):null,monthlyRecovery:form.monthlyRecovery?Number(form.monthlyRecovery):null}});setForm(empty);setMessage("Application submitted. It is now assigned to the first configured authorisation stage.");await load();}
  catch(x){setError(x.message||"Submission failed.");}finally{setBusy(false);}
 }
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
  <section className="panel"><h2>Official A4 forms</h2><div className="form-grid">{FORMS.map(f=><div className="form-field" key={f.value}><a href={f.url} target="_blank" rel="noreferrer">{f.label} — open / print A4</a></div>)}</div><p>Printed forms are reference copies. Submit the electronic application below to start the controlled authorisation pathway.</p></section>
  <section className="panel"><h2>Submit an application</h2><form onSubmit={submit}><div className="form-grid">
   <div className="form-field"><label htmlFor="staff-form-type">Application form</label><select id="staff-form-type" value={formType} onChange={e=>setFormType(e.target.value)}>{FORMS.map(f=><option key={f.value} value={f.value}>{f.label}</option>)}</select></div>
   <div className="form-field"><label htmlFor="staff-amount">Amount</label><input id="staff-amount" type="number" min="0.01" step="0.01" required value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})}/></div>
   <div className="form-field"><label htmlFor="staff-currency">Currency</label><select id="staff-currency" value={form.currency} onChange={e=>setForm({...form,currency:e.target.value})}><option>TZS</option><option>USD</option></select></div>
   <div className="form-field"><label htmlFor="staff-period">Period / claim date</label><input id="staff-period" required value={form.period} onChange={e=>setForm({...form,period:e.target.value})}/></div>
   {formType==="SALARY_ADVANCE_REQUEST"&&<><div className="form-field"><label>Recovery period (months)</label><input type="number" min="1" required value={form.recoveryMonths} onChange={e=>setForm({...form,recoveryMonths:e.target.value})}/></div><div className="form-field"><label>Monthly recovery amount</label><input type="number" min="0.01" step="0.01" required value={form.monthlyRecovery} onChange={e=>setForm({...form,monthlyRecovery:e.target.value})}/></div></>}
   {formType==="FUNDS_AVAILABILITY_CONFIRMATION"&&<><div className="form-field"><label>Programme / activity</label><input required value={form.programme} onChange={e=>setForm({...form,programme:e.target.value})}/></div><div className="form-field"><label>Budget line</label><input required value={form.budgetLine} onChange={e=>setForm({...form,budgetLine:e.target.value})}/></div><div className="form-field"><label>Funding source</label><input required value={form.fundingSource} onChange={e=>setForm({...form,fundingSource:e.target.value})}/></div></>}
   {formType==="EMERGENCY_LOAN_REQUEST"&&<div className="form-field"><label>Urgency justification</label><textarea required value={form.urgencyJustification} onChange={e=>setForm({...form,urgencyJustification:e.target.value})}/></div>}
   <div className="form-field" style={{gridColumn:"1/-1"}}><label htmlFor="staff-justification">Justification / details</label><textarea id="staff-justification" required rows="4" value={form.justification} onChange={e=>setForm({...form,justification:e.target.value})}/></div>
   <div className="form-field" style={{gridColumn:"1/-1"}}><label htmlFor="staff-supporting-reference">Supporting document reference</label><input id="staff-supporting-reference" value={form.supportingReference} onChange={e=>setForm({...form,supportingReference:e.target.value})}/></div>
  </div><button type="submit" disabled={busy||!config?.stages?.length}>{busy?"Submitting…":"Submit for authorisation"}</button>{!config?.stages?.length&&<p role="status">This form is not yet configured for submission. Contact the Executive Director to configure its authorisation route.</p>}</form></section>
  {isED&&<section className="panel"><h2>Configurable authorisation route</h2><p>ED-only configuration. Add as many sequential stages as required. Each stage is assigned to a distinct active Employee Register profile. Changes affect future submissions only.</p>
   <div className="form-field"><label>Configure form</label><select value={formType} onChange={e=>setFormType(e.target.value)}>{FORMS.map(f=><option key={f.value} value={f.value}>{f.label}</option>)}</select></div>
   {stages.map((stage,i)=><div className="card" key={i} style={{marginTop:12,padding:12}}><strong>Stage {i+1}</strong><label style={{display:"inline-flex",gap:8,marginLeft:12}}><input type="checkbox" checked={stage.mandatory!==false} onChange={e=>updateStage(i,"mandatory",e.target.checked)}/> Mandatory stage</label><div className="form-grid"><div className="form-field"><label>Stage name</label><input value={stage.stageName||""} onChange={e=>updateStage(i,"stageName",e.target.value)} placeholder="e.g. HR verification"/></div><div className="form-field"><label>Authorising profile</label><select value={stage.assigneeUid||""} onChange={e=>updateStage(i,"assigneeUid",e.target.value)}><option value="">Select active profile</option>{employees.filter(p=>p.uid!==profile?.uid&&!stages.some((s,j)=>j!==i&&s.assigneeUid===p.uid)).map(p=><option key={p.uid} value={p.uid}>{p.name} — {p.appointment}</option>)}</select></div><div className="form-field"><label>Decision responsibility</label><select value={stage.decisionType||"AUTHORISE"} onChange={e=>updateStage(i,"decisionType",e.target.value)}><option value="VERIFY">Verify</option><option value="RECOMMEND">Recommend</option><option value="AUTHORISE">Authorise</option><option value="CERTIFY">Certify</option></select></div><div className="form-field"><label>Effective from</label><input type="date" value={stage.effectiveFrom||""} onChange={e=>updateStage(i,"effectiveFrom",e.target.value)}/></div><div className="form-field"><label>Effective to (optional)</label><input type="date" value={stage.effectiveTo||""} onChange={e=>updateStage(i,"effectiveTo",e.target.value)}/></div></div><button type="button" className="secondary-button" disabled={busy} onClick={()=>setStages(old=>old.filter((_,j)=>j!==i))}>Remove stage</button></div>)}
   <button type="button" className="secondary-button" disabled={busy} onClick={()=>setStages(old=>[...old,blankStage()])}>Add approval stage</button>
   <div className="form-field" style={{marginTop:14}}><label>Post-authorisation Finance processing profile</label><select value={financeUid} onChange={e=>setFinanceUid(e.target.value)}><option value="">Select Finance profile</option>{financeEmployees.filter(p=>p.uid!==profile?.uid&&!stages.some(s=>s.assigneeUid===p.uid)).map(p=><option key={p.uid} value={p.uid}>{p.name} — {p.appointment}</option>)}</select></div>
   <button type="button" disabled={busy||!financeUid||!stages.length||stages.some(s=>!s.assigneeUid)} onClick={saveConfig}>Save authorisation route</button>
   <p>Current route version: {config?.version||"Not configured"}</p>
  </section>}
  <section className="panel"><h2>My pending authorisation tasks ({assigned.length})</h2>{assigned.map(r=><article className="card" key={r.id} style={{marginBottom:12,padding:12}}><strong>{FORMS.find(f=>f.value===r.formType)?.label||r.formType}</strong><p>{r.requesterName} · {r.payload?.currency} {Number(r.payload?.amount||0).toLocaleString()} · Stage {r.currentStage}</p><p>Status: {r.status}</p>{r.status==="FINANCE_PENDING"?<><button disabled={busy} onClick={()=>finance(r,"COMPLETE")}>Record payment / complete</button> <button className="secondary-button" disabled={busy} onClick={()=>finance(r,"RETURN")}>Return to requester</button></>:<><button disabled={busy} onClick={()=>decide(r,"APPROVE")}>Approve / advance</button> <button className="secondary-button" disabled={busy} onClick={()=>decide(r,"RETURN")}>Return</button> <button className="secondary-button" disabled={busy} onClick={()=>decide(r,"REJECT")}>Reject</button></>}{r.audit?.map((a,i)=><p key={i}>{a.event} · {a.actorUid} · {a.at}</p>)}</article>)}{!assigned.length&&!loading&&<p>No tasks are currently assigned to this profile.</p>}</section>
  <section className="panel"><h2>My applications ({own.length})</h2><div className="table-wrapper"><table><thead><tr><th>Form</th><th>Amount</th><th>Status</th><th>Assigned stage</th><th>History</th><th>Finance</th></tr></thead><tbody>{own.map(r=><tr key={r.id}><td>{FORMS.find(f=>f.value===r.formType)?.label||r.formType}</td><td>{r.payload?.currency} {Number(r.payload?.amount||0).toLocaleString()}</td><td>{r.status}</td><td>{r.currentStage||"—"}</td><td>{(r.audit||[]).map((a,i)=><div key={i}>{a.event} — {a.actorUid} — {a.at}</div>)}</td><td>{r.financeStatus||"Not ready"}{r.status==="RETURNED_TO_REQUESTER"&&<div><button type="button" className="secondary-button" disabled={busy} onClick={()=>resubmit(r)}>Resubmit</button></div>}</td></tr>)}{!own.length&&!loading&&<tr><td colSpan="6">No applications submitted.</td></tr>}</tbody></table></div></section>
  {loading&&<p role="status">Loading staff-form workflow…</p>}
 </div>;
}
