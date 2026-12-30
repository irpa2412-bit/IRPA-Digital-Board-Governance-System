import React,{useCallback,useEffect,useState}from"react";
import{auth}from"../firebase/config";
import{getGoogleDriveGatewayUrl}from"../firebase/gatewayUrl";

const initialSignatory={fullName:"",email:"",employeeUid:"",bankAccountReference:"",mandateDescription:"",effectiveFrom:new Date().toISOString().slice(0,10),effectiveTo:""};
export default function BankOperationsAdminPanel(){
 const[roster,setRoster]=useState({signatories:[],operators:[]});
 const[signatory,setSignatory]=useState(initialSignatory),[operatorUid,setOperatorUid]=useState("");
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(""),[error,setError]=useState(""),[message,setMessage]=useState("");
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
 const request=useCallback(async(path,{method="GET",body}={})=>{
  const user=auth.currentUser;if(!user)throw new Error("Sign in with your registered IRPA account.");
  const token=await user.getIdToken();
  const response=await fetch(gateway+path,{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Object.assign(new Error(data.error||"Bank operations request failed."),{code:data.code,status:response.status});
  return data;
 },[gateway]);
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{const data=await request("/api/kcb-bank-transfer/bank-operations/roster");setRoster({signatories:data.signatories||[],operators:data.operators||[]});}
  catch(e){setError((e.code?e.code+": ":"")+(e.message||"Unable to load bank operations register."));}
  finally{setLoading(false);}
 },[request]);
 useEffect(()=>{load();},[load]);
 const run=async(key,path,body,success)=>{
  setBusy(key);setError("");setMessage("");
  try{await request(path,{method:"POST",body});setMessage(success);await load();}
  catch(e){setError((e.code?e.code+": ":"")+(e.message||"Bank operations update failed."));}
  finally{setBusy("");}
 };
 const field=(label,key,type="text")=><label className="form-field" key={key}><span>{label}</span><input type={type} value={signatory[key]} onChange={e=>setSignatory(s=>({...s,[key]:e.target.value}))}/></label>;
 return <section className="panel" aria-labelledby="bank-operations-profile-heading" style={{marginTop:12,minWidth:0,overflowWrap:"anywhere"}}>
  <div className="panel-header"><div><h2 id="bank-operations-profile-heading">Bank Operations — ED Administrative Profile</h2><p className="panel-description">Bank-operation access is protected by Firebase two-factor authentication. ED management actions are separately verified by the Gateway. An IRPA system entry does not create or amend a legal bank mandate.</p></div></div>
  <p><strong>Mandatory 2FA:</strong> The ED, Finance users and every assigned bank-system operator must sign in with an enrolled second factor. If the Gateway reports BANK_OPERATIONS_2FA_REQUIRED, sign out and complete a fresh Firebase MFA sign-in before continuing.</p>
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}{message&&<div className="success-message action-feedback" role="status">{message}</div>}
  <h3>Register a bank signatory</h3>
  <p>New entries remain <strong>PENDING_BANK_VERIFICATION</strong>. They do not become an active bank mandate or authorise transfers until the bank's mandate process is separately completed and verified.</p>
  <div className="form-grid">{field("Full legal name","fullName")}{field("Registered email (optional)","email","email")}{field("IRPA Employee UID (optional)","employeeUid")}{field("Bank account reference / internal label (no account number)","bankAccountReference")}{field("Mandate scope / signing capacity","mandateDescription")}{field("Effective from","effectiveFrom","date")}{field("Effective to (optional)","effectiveTo","date")}</div>
  <div className="form-actions"><button type="button" disabled={Boolean(busy)||!signatory.fullName.trim()||!signatory.mandateDescription.trim()||!signatory.effectiveFrom} onClick={async()=>{await run("signatory","/api/kcb-bank-transfer/bank-operations/signatories",signatory,"Signatory proposal recorded as pending bank verification.");setSignatory(initialSignatory);}}>Add signatory proposal</button></div>
  <h3>Grant bank-system operator access</h3>
  <p>Enter the officer's Firebase UID. The Gateway verifies the account and activated IRPA identity. The grant remains <strong>PENDING_2FA</strong> until that officer signs in using Firebase MFA; only then does the system activate the bank-operations feature permission. The ED cannot grant this role to their own account.</p>
  <div className="form-field"><label htmlFor="bank-operator-uid">Officer Firebase UID</label><input id="bank-operator-uid" value={operatorUid} onChange={e=>setOperatorUid(e.target.value)} autoComplete="off"/></div>
  <div className="form-actions"><button type="button" disabled={Boolean(busy)||!operatorUid.trim()} onClick={async()=>{await run("operator","/api/kcb-bank-transfer/bank-operations/operators",{uid:operatorUid.trim()},"Operator assignment recorded; activation is pending the officer's MFA sign-in.");setOperatorUid("");}}>Grant bank-system operator</button></div>
  <h3>Registered bank signatories</h3>
  {loading?<p>Loading bank operations register…</p>:roster.signatories.length?<div className="table-responsive"><table><thead><tr><th>Name</th><th>Scope</th><th>Account reference</th><th>Status</th><th>Action</th></tr></thead><tbody>{roster.signatories.map(row=><tr key={row.id}><td>{row.fullName}<br/><small>{row.email||"No email recorded"}</small></td><td>{row.mandateDescription}</td><td>{row.bankAccountReference||"Not specified"}</td><td>{row.status}</td><td>{row.status!=="REVOKED"&&<button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={()=>run("revoke-signatory:"+row.id,"/api/kcb-bank-transfer/bank-operations/signatories/"+encodeURIComponent(row.id)+"/revoke",{reason:"Revoked by Executive Director"},"Signatory proposal revoked.")}>Revoke</button>}</td></tr>)}</tbody></table></div>:<p>No signatory proposals recorded.</p>}
  <h3>Bank-system operators</h3>
  {loading?<p>Loading operator register…</p>:roster.operators.length?<div className="table-responsive"><table><thead><tr><th>Officer</th><th>Capabilities</th><th>Status</th><th>Feature access</th><th>Action</th></tr></thead><tbody>{roster.operators.map(row=><tr key={row.uid}><td>{row.displayName||row.email}<br/><small>{row.uid}</small></td><td>{(row.capabilities||[]).join(", ")}</td><td>{row.status}</td><td>{row.permissionsActivated?"Activated after MFA":"Not activated"}</td><td>{row.status!=="REVOKED"&&<button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={()=>run("revoke-operator:"+row.uid,"/api/kcb-bank-transfer/bank-operations/operators/"+encodeURIComponent(row.uid)+"/revoke",{reason:"Revoked by Executive Director"},"Bank-system operator access revoked.")}>Revoke access</button>}</td></tr>)}</tbody></table></div>:<p>No bank-system operators have been assigned.</p>}
  <div className="form-actions"><button type="button" className="secondary-button" disabled={loading||Boolean(busy)} onClick={load}>Refresh register</button></div>
 </section>;
}
