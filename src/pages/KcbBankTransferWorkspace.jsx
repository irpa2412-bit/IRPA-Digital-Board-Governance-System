import React,{useCallback,useEffect,useState}from"react";
import{auth}from"../firebase/config";
import{getGoogleDriveGatewayUrl}from"../firebase/gatewayUrl";
import {navigateWorkflow} from "../firebase/workflowLinks";

function money(value,currency){return Number(value||0).toLocaleString("en-TZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" "+String(currency||"TZS")}
function statusLabel(value){return String(value||"UNKNOWN").replace(/_/g," ")}
export default function KcbBankTransferWorkspace(){
 const[connection,setConnection]=useState(null),[eligibleSheets,setEligibleSheets]=useState([]),[batches,setBatches]=useState([]),[transfers,setTransfers]=useState({}),[reconciliations,setReconciliations]=useState([]);
 const[accessDeclaration,setAccessDeclaration]=useState(null),[declarationAccepted,setDeclarationAccepted]=useState(false);
 const[paymentSheetId,setPaymentSheetId]=useState(""),[statementReference,setStatementReference]=useState(""),[csvText,setCsvText]=useState("");
 const[confirmingBatch,setConfirmingBatch]=useState(null),[confirmationPhrase,setConfirmationPhrase]=useState("");
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(""),[error,setError]=useState(""),[message,setMessage]=useState("");
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
 const request=useCallback(async(path,{method="GET",body}={})=>{
  const user=auth.currentUser;if(!user)throw new Error("Sign in again with your registered IRPA account.");
  if(!gateway)throw new Error("The secure Gateway is unavailable.");
  const response=await fetch(gateway+path,{method,headers:{Authorization:"Bearer "+await user.getIdToken(true),Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined,credentials:"omit",cache:"no-store"});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data.ok!==true)throw new Error(data.error||(response.status===404?"KCB Bank Transfer module is not enabled in this environment. The Finance handoff is coded but the connection flag remains OFF.":"KCB Bank Transfer request failed."));
  return data;
 },[gateway]);
 const load=useCallback(async({silent=false}={})=>{
  if(!silent)setLoading(true);setError("");
  try{
   const gate=await request("/api/kcb-bank-transfer/access-declaration");
   setAccessDeclaration(gate);
   if(gate.acknowledged!==true){
    setConnection(null);setEligibleSheets([]);setBatches([]);setTransfers({});setReconciliations([]);
    return;
   }
   const isFinance=gate.accessRole==="FINANCE";
   const[status,sheetResult,batchResult,reconciliationResult]=await Promise.all([
    request("/api/kcb-bank-transfer/connection/status"),
    isFinance?request("/api/kcb-bank-transfer/eligible-payment-sheets"):Promise.resolve({sheets:[]}),
    request("/api/kcb-bank-transfer/batches"),
    request("/api/kcb-bank-transfer/reconciliations")
   ]);
   setConnection(status);setEligibleSheets(sheetResult.sheets||[]);setBatches(batchResult.batches||[]);setReconciliations(reconciliationResult.reconciliations||[]);
   if(!silent&&isFinance)request("/api/kcb-bank-transfer/reminders/dispatch",{method:"POST",body:{}}).catch(()=>{});
  }catch(e){setError(e?.message||"Unable to load KCB Bank Transfer workspace.");}
  finally{if(!silent)setLoading(false);}
 },[request]);
 useEffect(()=>{void load();},[load]);
 const acknowledgeDeclaration=async()=>{
  setBusy("declaration");setError("");setMessage("");
  try{
   const result=await request("/api/kcb-bank-transfer/access-declaration",{method:"POST",body:{version:accessDeclaration?.version,accepted:true}});
   setAccessDeclaration(current=>({...current,...result,acknowledged:true}));
   setDeclarationAccepted(false);
   setMessage("Declaration acknowledged. A copy was accepted for delivery to your verified IRPA email. Payment actions remain subject to Finance authority and four-person controls.");
   await load({silent:true});
  }catch(e){setError(e?.message||"The declaration could not be recorded. Payment access remains blocked.");}
  finally{setBusy("");}
 };
 const withBusy=async(id,operation,success)=>{
  setBusy(id);setError("");setMessage("");
  try{const result=await operation();setMessage(success);await load({silent:true});return result;}
  catch(e){setError(e?.message||"KCB Bank Transfer action failed.");}
  finally{setBusy("");}
 };
 const testConnection=()=>withBusy("connection",()=>request("/api/kcb-bank-transfer/connection/test",{method:"POST",body:{}}),"KCB BUNI OAuth connection test passed. No funds were transferred.");
 const prepareBatch=()=>withBusy("prepare",()=>request("/api/kcb-bank-transfer/batches",{method:"POST",body:{paymentSheetId:paymentSheetId.trim()}}),"KCB transfer batch prepared from current authorised Finance records.");
 const loadTransfers=async batchId=>{
  await withBusy("transfers:"+batchId,async()=>{const result=await request("/api/kcb-bank-transfer/batches/"+encodeURIComponent(batchId)+"/transfers");setTransfers(current=>({...current,[batchId]:result.transfers||[]}));return result;},"Transfer rows refreshed.");
 };
 const action=(batchId,actionName,body,success)=>withBusy(actionName+":"+batchId,()=>request("/api/kcb-bank-transfer/batches/"+encodeURIComponent(batchId)+"/"+actionName,{method:"POST",body:body||{}}),success);
 const openTransferConfirmation=async batch=>{
  setBusy("review:"+batch.id);setError("");setMessage("");
  try{const result=await request("/api/kcb-bank-transfer/batches/"+encodeURIComponent(batch.id)+"/transfers");setTransfers(current=>({...current,[batch.id]:result.transfers||[]}));setConfirmationPhrase("");setConfirmingBatch(batch);}
  catch(e){setError(e?.message||"Unable to load transfer rows for final review.");}
  finally{setBusy("");}
 };
 const submitConfirmedBatch=async()=>{
  if(!confirmingBatch)return;
  const result=await withBusy("submit:"+confirmingBatch.id,()=>request("/api/kcb-bank-transfer/batches/"+encodeURIComponent(confirmingBatch.id)+"/authorise",{method:"POST",body:{confirmationPhrase}}),"ED final authorisation recorded and KCB dispatch initiated. Settlement remains unconfirmed until bank status or reconciliation.");
  if(result){setConfirmingBatch(null);setConfirmationPhrase("");}
 };
 const confirmationRows=confirmingBatch?(transfers[confirmingBatch.id]||[]):[];
 const requiredConfirmation=confirmingBatch?"SEND "+confirmingBatch.reference+" "+String(confirmingBatch.totalAmount)+" "+confirmingBatch.currency:"";
 const importStatement=()=>withBusy("statement",()=>request("/api/kcb-bank-transfer/reconciliation/import-csv",{method:"POST",body:{csvText,statementReference}}),"Bank statement imported. Review matched transfers and exceptions below.");
 const refreshTransfer=transferId=>withBusy("status:"+transferId,()=>request("/api/kcb-bank-transfer/transfers/"+encodeURIComponent(transferId)+"/status",{method:"POST",body:{}}),"KCB transfer status refreshed.");
 return <section className="panel" data-irpa-no-collapse data-kcb-bank-transfer="true" aria-label="KCB Bank Transfer and Reconciliation">
  <div className="panel-header"><div><span className="eyebrow">{accessDeclaration?.accessRole==="EXECUTIVE_DIRECTOR"?"EXECUTIVE DIRECTOR → KCB AUTHORISATION":accessDeclaration?.accessRole==="DIRECTOR_INTERNAL_OVERSIGHT"?"DIRECTOR INTERNAL OVERSIGHT → KCB OVERSIGHT":"FINANCE → KCB BANK"}</span><h2>{accessDeclaration?.accessRole==="EXECUTIVE_DIRECTOR"?"Executive Director — Bank Payment Authorisation":accessDeclaration?.accessRole==="DIRECTOR_INTERNAL_OVERSIGHT"?"Director Internal Oversight — Payment Oversight":"KCB Bank Transfer & Reconciliation"}</h2><p className="panel-description">{accessDeclaration?.accessRole==="EXECUTIVE_DIRECTOR"?"Inspect DIO-checked transfer batches, give final institutional authorisation and dispatch the transaction to KCB. The ED is the final disbursing authority.":accessDeclaration?.accessRole==="DIRECTOR_INTERNAL_OVERSIGHT"?"Inspect payment batches and transfer rows through the DIO profile extension. This access does not grant Finance preparation, bank initiation or ED final-authorisation rights.":"Prepare bank-transfer batches from Gateway-verified authorised Payment Sheet rows. Payment actions remain subject to separately verified workflow authority."}</p><p className="panel-description">Recorded payment participants receive email notices after each saved stage change. Outstanding reminders run daily at 07:00 Tanzania time and are also checked when an authorised Finance officer opens or refreshes this workspace.</p></div><button type="button" className="secondary-button" disabled={loading} onClick={()=>load()}>{loading?"Refreshing…":"Refresh"}</button></div>
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
  {message&&<div className="success-message action-feedback" role="status">{message}</div>}
  {accessDeclaration?.acknowledged!==true ? <div className="auth-message" role="group" aria-label="Mandatory payment operations declaration" style={{marginTop:14,padding:18,border:"2px solid #b45309"}}>
   <h3>Payment Operations Authentication Declaration</h3>
   <p>This declaration is mandatory for KCB payment operations. Your authenticated account must have completed two-factor sign-in. The current Executive Director office-holder alone gives final authorisation and dispatches the transaction to KCB; Finance staff cannot substitute for the ED. A copy will be sent to your verified IRPA email address before acknowledgement is recorded.</p>
   <p><strong>Verified email:</strong> {accessDeclaration?.email||auth.currentUser?.email||"Unavailable"}</p>
   {accessDeclaration?.declarationText?<div style={{whiteSpace:"pre-line",lineHeight:1.65,margin:"12px 0"}}>{accessDeclaration.declarationText}</div>:<p>{loading?"Loading the current declaration…":"The current declaration could not be loaded. Refresh after checking your authenticated Finance session."}</p>}
   {accessDeclaration?.version&&<p className="table-subtext">Declaration version: {accessDeclaration.version}</p>}
   <label className="form-field" style={{display:"flex",alignItems:"flex-start",gap:10,marginTop:12}}>
    <input type="checkbox" checked={declarationAccepted} onChange={e=>setDeclarationAccepted(e.target.checked)} disabled={!accessDeclaration?.version||loading||Boolean(busy)} />
    <span>I have read and acknowledge this payment operations declaration. I understand it applies to my payment duties and that my acknowledgement is recorded in the IRPA audit trail.</span>
   </label>
   <div className="form-actions"><button type="button" disabled={!declarationAccepted||!accessDeclaration?.version||loading||busy==="declaration"} onClick={acknowledgeDeclaration}>{busy==="declaration"?"Sending declaration copy…":"Acknowledge and email me a copy"}</button></div>
   <p className="table-subtext">The declaration email is informational and does not grant payment authority. Payment actions remain restricted to the authenticated officer’s verified authority. Every batch requires a Finance preparer, a different senior Finance verifier and an independent DIO check. The current ED office-holder then gives final authorisation and dispatches the transaction to KCB in the same controlled action.</p>
  </div> : <>
  <div className="dashboard-grid">
   <div className="stat-card"><span>Bank</span><strong>KCB Tanzania</strong><small>KCB BUNI business integration</small></div>
   <div className="stat-card"><span>Connection state</span><strong>{connection?statusLabel(connection.state):"Loading"}</strong><small>{connection?.environment||"Environment not configured"}</small></div>
   <div className="stat-card"><span>OAuth credentials</span><strong>{connection?.credentialsConfigured?"Configured":"Not configured"}</strong><small>Secret values are never displayed</small></div>
   <div className="stat-card"><span>Transfer contract</span><strong>{connection?.transferContractConfigured?"Configured":"Awaiting KCB API mapping"}</strong><small>Subscribed Tanzania funds-transfer API</small></div>
  </div>
  <div className="auth-message" style={{marginBottom:14}}>
   <strong>Connection readiness:</strong> {connection?.state==="READY_FOR_CONNECTION_TEST"?"KCB BUNI connection test is available.": "The bank connection remains disabled until the KCB-issued endpoint, OAuth credentials and official transfer/status API mapping are configured."}
   {connection?.missing?.length>0&&<div className="table-subtext" style={{marginTop:6}}>Required server configuration: {connection.missing.join(" · ")}</div>}
   {connection?.contractError&&<div className="table-subtext" role="alert" style={{marginTop:6}}>KCB API mapping error: {connection.contractError}</div>}
   <div className="table-subtext" style={{marginTop:6}}>OAuth test validates connectivity only. A successful API submission is not proof of payment; PAID requires a verified KCB status enquiry or matched bank statement.</div>
  </div>
  {accessDeclaration?.accessRole==="EXECUTIVE_DIRECTOR"&&<div className="auth-message" style={{marginBottom:14}}><strong>ED PROFILE EXTENSION — FINAL AUTHORISATION AND DISPATCH.</strong><p>The current ED office-holder can inspect payment batches and transaction details, then give final institutional authorisation and dispatch the transaction to KCB in the same authenticated action. The ED cannot prepare, perform senior Finance verification or perform the DIO check. The final action remains subject to the Gateway's current authority check.</p></div>}
  {accessDeclaration?.accessRole==="DIRECTOR_INTERNAL_OVERSIGHT"&&<div className="auth-message" style={{marginBottom:14}}><strong>DIO PROFILE EXTENSION — INDEPENDENT CHECK.</strong><p>The current DIO office-holder can inspect payment batches and transfer rows, then independently check or reject batches after senior Finance verification. DIO cannot prepare or initiate bank transfers and cannot cast the ED's final authorisation.</p></div>}
  {accessDeclaration?.accessRole==="FINANCE"&&<div className="form-actions" style={{marginBottom:18}}>
   <button type="button" className="secondary-button" disabled={busy==="connection"||!connection?.oauthReady} onClick={testConnection}>{busy==="connection"?"Testing…":"Test KCB connection"}</button>
  </div>}
  {accessDeclaration?.accessRole==="FINANCE"&&<div className="form-grid">
   <label className="form-field"><span className="finance-field-label">Finance archive — eligible authorised Payment Sheets</span><select value={paymentSheetId} onChange={e=>setPaymentSheetId(e.target.value)}><option value="">Select an eligible Finance handoff</option>{eligibleSheets.filter(sheet=>sheet.eligibleRows>0).map(sheet=><option key={sheet.id} value={sheet.id}>{sheet.title} · {sheet.period} · {sheet.eligibleRows} bank rows · {money(sheet.totalAmount,sheet.currency)} · {sheet.recordOrigin}</option>)}</select></label>
   <div className="form-field"><span className="finance-field-label">Prepare transfer batch</span><button type="button" disabled={busy==="prepare"||!paymentSheetId.trim()} onClick={prepareBatch}>{busy==="prepare"?"Preparing…":"Prepare KCB bank-transfer batch"}</button></div>
  </div>}
  <p className="panel-description">The selector reads the live Finance handoff destination from Gateway and lists only Payment Sheets with eligible bank-account rows. Blocked rows are counted separately for review. Only authorised, confirmed, unflagged rows with intact signed and archive hashes are eligible. Payee account numbers are retained encrypted and never shown in this queue.</p>
  {eligibleSheets.some(sheet=>sheet.blockedRows>0)&&<div className="auth-message" role="status" style={{marginBottom:12}}>Some authorised bank-account rows are excluded from batch preparation because their source archive, particulars or integrity checks need review. {eligibleSheets.reduce((sum,sheet)=>sum+Number(sheet.blockedRows||0),0)} blocked rows across {eligibleSheets.filter(sheet=>sheet.blockedRows>0).length} Payment Sheet(s).</div>}
  {!eligibleSheets.length&&accessDeclaration?.accessRole==="FINANCE"&&<p className="table-subtext">No eligible bank-account Payment Sheets are currently visible in the Finance handoff queue.</p>}
  <div className="table-wrapper"><table><thead><tr><th>Batch reference</th><th>Payment Sheet</th><th>Transfers</th><th>Total</th><th>State</th><th>Prepared by</th><th>Finance verified by</th><th>DIO checked by</th><th>Dispatched by ED</th><th>Authorised by</th><th>Actions</th><th>Central Authorization Context</th></tr></thead><tbody>
   {loading?<tr><td colSpan="11">Loading transfer batches…</td></tr>:batches.length?batches.map(batch=><tr key={batch.id}>
    <td><strong>{batch.reference}</strong><div className="table-subtext">{batch.id}</div></td><td>{batch.paymentSheetId}</td><td>{batch.transferCount}</td><td>{money(batch.totalAmount,batch.currency)}</td><td><span className="status-badge">{statusLabel(batch.status)}</span></td>
    <td>{batch.preparedByUid||batch.createdByUid||"—"}</td><td>{batch.checkedByUid||"—"}</td><td>{batch.dioCheckedByUid||"—"}</td><td>{batch.initiatedByUid||"—"}</td><td>{batch.authorisedByUid||"—"}</td>
    <td><div className="form-actions">
     <button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={()=>loadTransfers(batch.id)}>View rows</button>
     {accessDeclaration?.accessRole==="FINANCE"&&batch.status==="DRAFT"&&<button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={()=>action(batch.id,"submit-for-approval",{},"Batch submitted for independent checking.")}>Submit for checking</button>}
     {accessDeclaration?.accessRole==="FINANCE"&&batch.status==="AWAITING_SECOND_APPROVAL"&&<><button type="button" disabled={Boolean(busy)} onClick={()=>action(batch.id,"approve",{decision:"APPROVE"},"Independent senior Finance verification recorded. The batch is now awaiting the DIO check.")}>Check batch</button><button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={()=>action(batch.id,"approve",{decision:"REJECT"},"Batch rejected.")}>Reject</button></>}
     {accessDeclaration?.accessRole==="DIRECTOR_INTERNAL_OVERSIGHT"&&batch.status==="AWAITING_DIO_CHECK"&&<><button type="button" disabled={Boolean(busy)} onClick={()=>action(batch.id,"oversight-check",{decision:"APPROVE"},"DIO independent payment check recorded. The batch is ready for ED final authorisation and dispatch.")}>DIO check batch</button><button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={()=>action(batch.id,"oversight-check",{decision:"REJECT"},"DIO rejected the batch.")}>Reject / return</button></>}
     
     {accessDeclaration?.accessRole==="EXECUTIVE_DIRECTOR"&&batch.status==="AWAITING_FINAL_AUTHORIZATION"&&<button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={()=>openTransferConfirmation(batch)}>ED final authorisation &amp; dispatch — review batch</button>}
     {accessDeclaration?.accessRole==="EXECUTIVE_DIRECTOR"&&batch.status==="AUTHORISED_FOR_BANK_INITIATION"&&<button type="button" disabled={Boolean(busy)} onClick={()=>action(batch.id,"submit",{},"ED-authorised dispatch requested. Check KCB status; do not retry an uncertain result.")}>Resume ED-authorised dispatch</button>}
     
    </div></td><td><button type="button" className="secondary-button" onClick={()=>navigateWorkflow("Authorization & Approvals",{sourcePortal:"Finance Portal — KCB Bank Transfer",sourceRecordType:"Finance",sourceRecordId:batch.id,sourceRecordReference:batch.reference||batch.id,sourceTitle:"KCB transfer batch "+(batch.reference||batch.id),requestCategory:"Financial Authorization"})}>Open central authorization context</button><div className="table-subtext">Does not replace the four-role KCB controls or ED final dispatch.</div></td>
   </tr>):<tr><td colSpan="11">No KCB bank-transfer batches have been prepared.</td></tr>}
  </tbody></table></div>
  {confirmingBatch&&<div className="auth-message" role="alertdialog" aria-labelledby="kcb-final-confirm-title" aria-describedby="kcb-final-confirm-warning" style={{marginTop:16,padding:16,border:"2px solid #b45309"}}>
   <h3 id="kcb-final-confirm-title">Executive Director final authorisation and KCB dispatch — mandatory final control</h3>
   <p id="kcb-final-confirm-warning"><strong>Bank transfers may move funds and may not be reversible.</strong> This final vote is reserved exclusively to the current Executive Director office-holder verified by the Gateway. The ED must be distinct from the Finance preparer, senior Finance verifier and DIO checker. The ED's final authorisation dispatches the transaction to KCB; no separate Finance bank initiator follows. A delegate, Finance officer or other director cannot substitute for the ED. Check every payee and amount below before proceeding.</p>
   <p><strong>Batch:</strong> {confirmingBatch.reference} · <strong>Payment Sheet:</strong> {confirmingBatch.paymentSheetId} · <strong>Origin:</strong> {confirmingBatch.recordOrigin}</p>
   <p><strong>Total:</strong> {money(confirmingBatch.totalAmount,confirmingBatch.currency)} · <strong>Transfers:</strong> {confirmingBatch.transferCount}</p>
   <div className="table-wrapper"><table><thead><tr><th>Payee</th><th>Amount</th><th>IRPA reference</th></tr></thead><tbody>{confirmationRows.map(row=><tr key={row.id}><td>{row.payee}</td><td>{money(row.amount,row.currency)}</td><td>{row.irpaReference||"—"}</td></tr>)}</tbody></table></div>
   <p>To give final authorisation and dispatch this exact batch to KCB, type the following phrase without changes:</p>
   <p><strong>{requiredConfirmation}</strong></p>
   <label className="form-field"><span className="finance-field-label">Type the exact confirmation phrase</span><input value={confirmationPhrase} onChange={e=>setConfirmationPhrase(e.target.value)} autoComplete="off" spellCheck="false" placeholder="Enter the full confirmation phrase"/></label>
   <div className="form-actions"><button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={()=>{setConfirmingBatch(null);setConfirmationPhrase("");}}>Cancel — do not transfer</button><button type="button" disabled={Boolean(busy)||!connection?.transferReady||confirmationRows.length!==Number(confirmingBatch.transferCount)||confirmationPhrase!==requiredConfirmation} onClick={submitConfirmedBatch}>ED final authorisation & dispatch to KCB</button></div>
  </div>}
  {Object.entries(transfers).map(([batchId,rows])=><div key={batchId} style={{marginTop:14}}><h3>Transfer rows — {batchId}</h3><div className="table-wrapper"><table><thead><tr><th>Payee</th><th>Amount</th><th>IRPA transfer reference</th><th>Prepared by</th><th>Checked by</th><th>Dispatched by ED</th><th>Authorised by</th><th>Transfer state</th><th>Bank reference</th><th>Reconciliation</th><th>Action</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.payee}</td><td>{money(row.amount,row.currency)}</td><td><span className="table-subtext">{row.irpaReference||"—"}</span></td><td>{row.preparedByUid||"—"}</td><td>{row.checkedByUid||"—"}</td><td>{row.initiatedByUid||"—"}</td><td>{row.authorisedByUid||"—"}</td><td><span className="status-badge">{statusLabel(row.status)}</span></td><td>{row.bankReference||"Not yet returned"}</td><td>{statusLabel(row.reconciliationStatus)}</td><td><button type="button" className="secondary-button" disabled={Boolean(busy)||!["PROCESSING","UNKNOWN"].includes(row.status)} onClick={()=>refreshTransfer(row.id)}>Check KCB status</button></td></tr>)}</tbody></table></div></div>)}
  {accessDeclaration?.accessRole==="FINANCE"&&<div style={{marginTop:20}}><h3>Bank statement reconciliation</h3><p className="panel-description">Import the KCB statement using the canonical columns shown below. Only exact settled debit matches by IRPA transfer reference, amount and currency are marked PAID; all other rows are exceptions for Finance review.</p>
   <p className="table-subtext">irpaReference,bankReference,amount,currency,direction,status,transactionDate</p>
   <label className="form-field"><span className="finance-field-label">Statement reference</span><input value={statementReference} onChange={e=>setStatementReference(e.target.value)} placeholder="KCB statement or settlement reference"/></label>
   <label className="form-field"><span className="finance-field-label">KCB statement CSV</span><textarea value={csvText} onChange={e=>setCsvText(e.target.value)} rows={6} placeholder={"irpaReference,bankReference,amount,currency,direction,status,transactionDate\nIRPA-...,KCB-...,25000,TZS,DEBIT,SETTLED,2026-12-31T10:00:00Z"}/></label>
   <div className="form-actions"><button type="button" disabled={Boolean(busy)||!csvText.trim()} onClick={importStatement}>{busy==="statement"?"Importing…":"Import and reconcile statement"}</button></div>
  </div>}
  <div style={{marginTop:16}}><h3>Reconciliation history</h3><div className="table-wrapper"><table><thead><tr><th>Statement</th><th>Imported</th><th>Rows</th><th>Matched</th><th>Exceptions</th></tr></thead><tbody>{reconciliations.length?reconciliations.map(row=><tr key={row.id}><td>{row.statementReference||row.id}</td><td>{row.importedAt||"—"}</td><td>{row.rows}</td><td>{row.matched}</td><td>{row.exceptions}</td></tr>):<tr><td colSpan="5">No bank statements have been reconciled.</td></tr>}</tbody></table></div></div>
  <p className="panel-description" style={{marginTop:14}}>The workflow does not schedule recurring transfers, retry uncertain bank submissions, bypass KCB signatory controls, or mark an instruction paid on submission. Production release remains disabled until KCB issues IRPA’s production subscription and credentials.</p>
  </>}
 </section>;
}
