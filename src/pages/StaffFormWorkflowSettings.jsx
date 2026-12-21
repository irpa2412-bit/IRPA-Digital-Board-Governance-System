import React,{useEffect,useState}from"react";
import{auth}from"../firebase/config";
import{getGoogleDriveGatewayUrl}from"../firebase/gatewayUrl";
const FORMS=[["SALARY_REQUEST","Salary / Payroll Payment"],["SALARY_ADVANCE_REQUEST","Salary Advance Request"],["SPECIAL_LOAN_REQUEST","Special Loan Request"],["LEAVE_APPLICATION","Staff Leave Application"],["LEAVE_EXTENSION_REQUEST","Leave Extension Request"],["LEAVE_CANCELLATION_REQUEST","Leave Cancellation Request"],["RETURN_FROM_LEAVE_NOTICE","Return from Leave / Resumption Notice"],["ALLOWANCE_REQUEST","Allowance Request"],["PER_DIEM_REQUEST","Per Diem Request"],["REIMBURSEMENT_REQUEST","Reimbursement / Expense Claim"],["TRAVEL_EXPENSE_CLAIM","Travel / Expense Claim"],["EMERGENCY_LOAN_REQUEST","Emergency Loan Request"],["OTHER_EMPLOYEE_PAYMENT","Other Employee Payment"],["FUNDS_AVAILABILITY_CONFIRMATION","Funds Availability Confirmation"]];
const FINANCIAL_FORM_TYPES=new Set(["SALARY_REQUEST","SALARY_ADVANCE_REQUEST","SPECIAL_LOAN_REQUEST","ALLOWANCE_REQUEST","PER_DIEM_REQUEST","REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM","EMERGENCY_LOAN_REQUEST","OTHER_EMPLOYEE_PAYMENT","FUNDS_AVAILABILITY_CONFIRMATION"]);
const newStage=()=>({stageName:"",assigneeUid:"",decisionType:"VERIFY",mandatory:true,effectiveFrom:new Date().toISOString().slice(0,10),effectiveTo:""});
export default function StaffFormWorkflowSettings(){
 const[formType,setFormType]=useState(FORMS[0][0]),[employees,setEmployees]=useState([]),[stages,setStages]=useState([newStage()]),[financeUid,setFinanceUid]=useState(""),[version,setVersion]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 async function api(method="GET",body){
  const user=auth.currentUser;if(!user)throw new Error("Authentication is required.");
  const token=await user.getIdToken();let sessionId="";try{sessionId=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
  const response=await fetch(getGoogleDriveGatewayUrl()+"/api/staff-form-workflow/config?formType="+encodeURIComponent(formType),{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...(sessionId?{"x-irpa-access-session":sessionId}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const result=await response.json().catch(()=>({}));if(!response.ok||result.ok!==true)throw new Error(result.error||"Unable to manage staff-form authorisation settings.");return result;
 }
 async function load(){setError("");try{const result=await api();setEmployees(result.employees||[]);const config=result.config;setStages(config?.stages?.map(x=>({...x}))||[newStage()]);setFinanceUid(config?.financeAssigneeUid||"");setVersion(config?.version||0);}catch(e){setError(e.message||"Unable to load route settings.");}}
 useEffect(()=>{load()},[formType]);
 function change(i,key,value){setStages(old=>old.map((s,n)=>n===i?{...s,[key]:value}:s));}
 function move(i,delta){setStages(old=>{const target=i+delta;if(target<0||target>=old.length)return old;const next=[...old];[next[i],next[target]]=[next[target],next[i]];return next;});}
 async function save(e){e.preventDefault();setBusy(true);setError("");setMessage("");try{const result=await api("PUT",{formType,stages:stages.map(s=>({...s,formTypes:[formType]})),financeAssigneeUid:financeUid});setVersion(result.config.version);setMessage("Authorisation route saved. It applies to future submissions only.");}catch(x){setError(x.message||"Unable to save the authorisation route.");}finally{setBusy(false);}}
 const finance=employees.filter(p=>/finance|accountant/i.test(p.appointment||""));
 const needsFinance=FINANCIAL_FORM_TYPES.has(formType);
 return <section className="panel" aria-labelledby="staff-form-route-settings-heading">
  <div className="panel-header"><div><h2 id="staff-form-route-settings-heading">Staff Form Authorisation Routes</h2><span>Executive Director-controlled, Employee Register-based sequential authorisation. Existing submissions retain their original route snapshot.</span></div></div>
  <form onSubmit={save}>
   <div className="form-field"><label htmlFor="staff-route-form">Staff form</label><select id="staff-route-form" value={formType} onChange={e=>setFormType(e.target.value)}>{FORMS.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></div>
   <h3>Sequential approval stages</h3>
   {stages.map((stage,i)=><article className="card" key={i} style={{padding:12,marginBottom:10}}><strong>Stage {i+1}</strong> <button type="button" className="secondary-button" disabled={busy||i===0} onClick={()=>move(i,-1)}>Move up</button> <button type="button" className="secondary-button" disabled={busy||i===stages.length-1} onClick={()=>move(i,1)}>Move down</button><label style={{display:"inline-flex",gap:8,marginLeft:12}}><input type="checkbox" checked={stage.mandatory!==false} onChange={e=>change(i,"mandatory",e.target.checked)}/> Mandatory</label><div className="form-grid">
    <div className="form-field"><label>Stage name</label><input value={stage.stageName||""} onChange={e=>change(i,"stageName",e.target.value)} placeholder="e.g. HR eligibility verification"/></div>
    <div className="form-field"><label>Authorising profile</label><select required value={stage.assigneeUid||""} onChange={e=>change(i,"assigneeUid",e.target.value)}><option value="">Select active Employee Register profile</option>{employees.filter(p=>p.uid!==auth.currentUser?.uid&&!stages.some((x,j)=>j!==i&&x.assigneeUid===p.uid)).map(p=><option key={p.uid} value={p.uid}>{p.name} — {p.appointment}</option>)}</select></div>
    <div className="form-field"><label>Decision responsibility</label><select value={stage.decisionType||"AUTHORISE"} onChange={e=>change(i,"decisionType",e.target.value)}><option value="VERIFY">Verify</option><option value="RECOMMEND">Recommend</option><option value="AUTHORISE">Authorise</option><option value="CERTIFY">Certify</option></select></div>
    <div className="form-field"><label>Effective from</label><input type="date" required value={stage.effectiveFrom||""} onChange={e=>change(i,"effectiveFrom",e.target.value)}/></div>
    <div className="form-field"><label>Effective to (optional)</label><input type="date" value={stage.effectiveTo||""} onChange={e=>change(i,"effectiveTo",e.target.value)}/></div>
   </div><button type="button" className="secondary-button" disabled={busy} onClick={()=>setStages(old=>old.filter((_,j)=>j!==i))}>Remove stage</button></article>)}
   <button type="button" className="secondary-button" disabled={busy} onClick={()=>setStages(old=>[...old,newStage()])}>Add approval stage</button>
   {needsFinance&&<div className="form-field" style={{marginTop:14}}><label htmlFor="staff-route-finance">Final Finance processing profile</label><select id="staff-route-finance" required value={financeUid} onChange={e=>setFinanceUid(e.target.value)}><option value="">Select active Finance / Accountancy profile</option>{finance.filter(p=>p.uid!==auth.currentUser?.uid&&!stages.some(s=>s.assigneeUid===p.uid)).map(p=><option key={p.uid} value={p.uid}>{p.name} — {p.appointment}</option>)}</select></div>}
   <button type="submit" disabled={busy||!stages.length||stages.some(s=>!s.assigneeUid)||(needsFinance&&!financeUid)}>{busy?"Saving…":"Save authorisation route"}</button>
  </form>
  <p>Current route version: {version||"Not configured"}. A route must include at least one mandatory stage. Every selected stage must be distinct and cannot be the configuring Executive Director. Financial forms also require a separate Finance processing profile; leave and resumption forms do not route to Finance.</p>
  {error&&<div className="error-message" role="alert">{error}</div>}{message&&<div className="success-message" role="status">{message}</div>}
 </section>;
}
