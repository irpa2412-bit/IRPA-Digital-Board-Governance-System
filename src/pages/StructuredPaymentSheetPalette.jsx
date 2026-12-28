import React,{useCallback,useEffect,useState} from "react";
import {onAuthStateChanged} from "firebase/auth";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";

const panel={border:"1px solid var(--border)",borderRadius:12,padding:16,margin:"14px 0",background:"var(--panel, #fff)",color:"#17211b"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
const emailPattern=/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const CURRENCY="TZS";
const MAX_DAYS=3660;
const MAX_DAILY_AMOUNT_MINOR=100000000000; // TZS 1,000,000,000.00, held as integer minor units
const MAX_SHEET_TOTAL_MINOR=1000000000000000; // TZS 10,000,000,000,000.00
const toMinorUnits=value=>{
 const text=String(value??"").trim();
 if(!/^\d+(?:\.\d{1,2})?$/.test(text))return null;
 const [whole,fraction=""]=text.split(".");
 const minor=Number(whole)*100+Number((fraction+"00").slice(0,2));
 return Number.isSafeInteger(minor)&&minor>0&&minor<=MAX_DAILY_AMOUNT_MINOR?minor:null;
};
const moneyFromMinor=minor=>(minor/100).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
 feat/payment-sheet-row-authorisation-20261227
const declarationVersion="IRPA-PAYMENT-SHEET-CONFIDENTIALITY-1.0";
const declarationText="I confirm that this is an authorised confidential payment sheet. Each signer will receive only their own row and the shared payment-sheet terms.";
export default function StructuredPaymentSheetPalette(){
 const title="Confidential Payment Sheet",period=new Intl.DateTimeFormat("en-US",{month:"long",year:"numeric"}).format(new Date());
 const [rows,setRows]=useState([{email:"",paymentMethod:"",dailyAmount:"",days:""}]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[result,setResult]=useState(null),[declaration,setDeclaration]=useState(false),[dataMode,setDataMode]=useState("TRIAL"),[actualConfirmed,setActualConfirmed]=useState(false),[financeAttendants,setFinanceAttendants]=useState([]),[financeAttendantUid,setFinanceAttendantUid]=useState(""),[attendantsLoading,setAttendantsLoading]=useState(false);

const declarationVersion="IRPA-PAYMENT-SHEET-DECLARATION-1.0";
const declarationText="I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.";
export default function StructuredPaymentSheetPalette({declarationAccepted=false,declarationAcceptedAt=""}={}){
 const title="Payment Sheet",period=new Intl.DateTimeFormat("en-US",{month:"long",year:"numeric"}).format(new Date());
 const [rows,setRows]=useState([{email:"",paymentMethod:"",dailyAmount:"",days:""}]),[authoriserEmail,setAuthoriserEmail]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[result,setResult]=useState(null),[dataMode,setDataMode]=useState("TRIAL"),[actualConfirmed,setActualConfirmed]=useState(false);
 main
 const rowTotalMinor=row=>{const daily=toMinorUnits(row.dailyAmount),days=Number(row.days);const total=daily!==null&&Number.isInteger(days)&&days>0&&days<=MAX_DAYS?daily*days:0;return Number.isSafeInteger(total)?total:0;};
 const signerEmails=rows.map(row=>row.email.trim().toLowerCase()).filter(Boolean);
 const hasDuplicateEmails=new Set(signerEmails).size!==signerEmails.length;
 const rowsReady=rows.length>0&&rows.length<=10&&!hasDuplicateEmails&&rows.every(row=>emailPattern.test(row.email.trim().toLowerCase())&&["bank_account","mobile_money"].includes(String(row.paymentMethod||""))&&toMinorUnits(row.dailyAmount)!==null&&Number.isInteger(Number(row.days))&&Number(row.days)>0&&Number(row.days)<=MAX_DAYS);
 const sheetTotalMinor=rows.reduce((sum,row)=>sum+rowTotalMinor(row),0);
 const totalsSafe=Number.isSafeInteger(sheetTotalMinor)&&sheetTotalMinor<=MAX_SHEET_TOTAL_MINOR;
 const update=(index,key,value)=>setRows(old=>old.map((row,i)=>i===index?{...row,[key]:value}:row));
 const addRow=()=>setRows(old=>old.length>=10?old:[...old,{email:"",paymentMethod:"",dailyAmount:"",days:""}]);
 const removeRow=index=>setRows(old=>old.filter((_,i)=>i!==index));
 const loadFinanceAttendants=useCallback(async()=>{
  const current=auth.currentUser;if(!current)return;
  setAttendantsLoading(true);
  try{
   const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\\/+$/,"");
   if(!gateway)throw new Error("The secure Gateway URL is not configured.");
   const token=await current.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/finance-attendants",{headers:{Authorization:"Bearer "+token,Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The current Employee / Member Register could not be read.");
   const values=Array.isArray(data.attendants)?data.attendants:[];
   setFinanceAttendants(values);
   setFinanceAttendantUid(previous=>values.some(item=>item.uid===previous)?previous:values[0]?.uid||"");
  }catch(e){setError(e?.message||"Finance attendant records could not be loaded.");setFinanceAttendants([]);setFinanceAttendantUid("");}
  finally{setAttendantsLoading(false);}
 },[]);
 useEffect(()=>{
  const unsubscribe=onAuthStateChanged(auth,user=>{if(user)void loadFinanceAttendants();else{setFinanceAttendants([]);setFinanceAttendantUid("");}});
  return()=>unsubscribe();
 },[loadFinanceAttendants]);
 const submit=async()=>{
  setBusy(true);setError("");setResult(null);
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in before creating a payment sheet.");
   if(current.emailVerified!==true||!emailPattern.test(String(current.email||"").trim()))throw new Error("Verify the email address on your signed-in account before sending payment-sheet invitations.");
   const ownerEmail=String(current.email).trim().toLowerCase();
   const signers=rows.map(row=>({email:row.email.trim().toLowerCase(),paymentMethod:String(row.paymentMethod||"").toLowerCase(),dailyAmountMinorUnits:toMinorUnits(row.dailyAmount),days:Number(row.days)}));
 feat/payment-sheet-row-authorisation-20261227
   if(!financeAttendantUid||!financeAttendants.some(item=>item.uid===financeAttendantUid))throw new Error("Select a Finance attendant from the active Employee / Member Register list.");
   if(!declaration||!rowsReady||!totalsSafe||signers.some(row=>!emailPattern.test(row.email)||!["bank_account","mobile_money"].includes(row.paymentMethod)||!Number.isSafeInteger(row.dailyAmountMinorUnits)||row.dailyAmountMinorUnits<=0||!Number.isInteger(row.days)||row.days<1||row.days>MAX_DAYS))throw new Error("For each payee, select a payment method, enter a unique valid email, positive whole days and daily amount, then accept the confidentiality declaration.");

   if(!declarationAccepted||!Number.isFinite(Date.parse(String(declarationAcceptedAt||"")))||!rowsReady||!totalsSafe||signers.some(row=>!emailPattern.test(row.email)||!["bank_account","mobile_money"].includes(row.paymentMethod)||!Number.isSafeInteger(row.dailyAmountMinorUnits)||row.dailyAmountMinorUnits<=0||!Number.isInteger(row.days)||row.days<1||row.days>MAX_DAYS))throw new Error("For each payee, select a payment method, enter a unique valid email, positive whole days and daily amount, after completing the signing declaration.");
 main
   if(dataMode==="ACTUAL"&&!actualConfirmed)throw new Error("Confirm the ACTUAL-data request before submitting.");
   const nominatedEmail=authoriserEmail.trim().toLowerCase();if(!emailPattern.test(nominatedEmail))throw new Error("Enter the current Executive Director or an active ED delegate email before sending any invitations.");
   const token=await current.getIdToken(true),gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
   if(!gateway)throw new Error("The secure Gateway URL is not configured.");
 feat/payment-sheet-row-authorisation-20261227
   const confidentialityDeclaration={accepted:true,version:declarationVersion,text:declarationText,acceptedAt:new Date().toISOString(),actorUid:current.uid};
   const response=await fetch(gateway+"/api/payment-sheets/structured",{method:"POST",headers:{Authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({documentType:"PAYMENT_SHEET",requesterUid:current.uid,title:title.trim(),period:period.trim(),ownerCollectionEmail:ownerEmail,ownerCollectionEmailConfirmation:ownerEmail,financeAttendantUid,dataMode,actualDataConfirmed:dataMode==="ACTUAL"&&actualConfirmed,confidentialityDeclaration,signers,currency:CURRENCY}),credentials:"omit",cache:"no-store"});

   const paymentSheetDeclaration={accepted:true,version:declarationVersion,text:declarationText,acceptedAt:String(declarationAcceptedAt),actorUid:current.uid};
   const response=await fetch(gateway+"/api/payment-sheets/structured",{method:"POST",headers:{Authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({documentType:"PAYMENT_SHEET",requesterUid:current.uid,title:title.trim(),period:period.trim(),ownerCollectionEmail:ownerEmail,ownerCollectionEmailConfirmation:ownerEmail,authoriserEmail:nominatedEmail,dataMode,actualDataConfirmed:dataMode==="ACTUAL"&&actualConfirmed,paymentSheetDeclaration,signers,currency:CURRENCY}),credentials:"omit",cache:"no-store"});
 main
   const created=await response.json().catch(()=>({}));if(!response.ok||created.ok!==true)throw new Error(created.error||"Gateway could not create the structured payment sheet.");
   const terms=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(created.id)+"/terms",{method:"POST",headers:{Authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({termsVersion:"IRPA-PAYMENT-TERMS-2026-12-v1"}),credentials:"omit",cache:"no-store"});
   const accepted=await terms.json().catch(()=>({}));if(!terms.ok||accepted.ok!==true)throw new Error(accepted.error||"Payer terms were not accepted; the sheet remains an unsent draft.");
   const sent=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(created.id)+"/send",{method:"POST",headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"});
   const dispatched=await sent.json().catch(()=>({}));if(!sent.ok||dispatched.ok!==true)throw new Error(dispatched.error||"The sheet was created but invitation dispatch did not complete.");
   setResult({...created,dispatch:dispatched});
  }catch(e){setError(e?.message||"Payment Sheet submission failed.");}
  finally{setBusy(false);}
 };
 return <section style={panel} data-payment-sheet-palette="structured">
  <h3>Payment Sheet</h3>
  <p>As the payer/requester, enter each payee (signer) email, choose the method for that payee, and enter days and daily amount. Row totals and the overall total are calculated automatically. Each payee receives a direct signing link and enters only their own receiving particulars and signature. Your verified account email receives the payer confirmation link. No PDF upload, masking or field placement is used.</p>
  <p><strong>Period:</strong> {period} · <strong>Payment method:</strong> Selected by requester for each payee</p>
  <label style={{display:"block",maxWidth:220}}>Currency (default assumption; two decimal places)<input aria-label="Payment sheet currency" value={CURRENCY} readOnly style={{display:"block",width:"100%",boxSizing:"border-box"}}/></label>
  <label style={{display:"block",marginTop:10}}>Data mode<select aria-label="Payment data mode" value={dataMode} onChange={e=>{setDataMode(e.target.value);setActualConfirmed(false);}} style={{display:"block",width:"100%",maxWidth:280}}><option value="TRIAL">TRIAL — synthetic test data</option><option value="ACTUAL">ACTUAL — real organisational data</option></select></label>
  {dataMode==="ACTUAL"&&<label style={{display:"flex",gap:8,alignItems:"flex-start",marginTop:8}}><input type="checkbox" checked={actualConfirmed} onChange={e=>setActualConfirmed(e.target.checked)}/>I explicitly confirm this ACTUAL-data request. The Gateway will reject it if the ACTUAL gate is closed.</label>}
 feat/payment-sheet-row-authorisation-20261227
  <h4>Finance attendant</h4>
  <p>The attendant is identified by their authenticated UID in the active Employee Register or Member Register. Do not enter an email address as identity proof.</p>
  <label style={{display:"block",maxWidth:520}}>Assigned Finance attendant
   <select aria-label="Assigned Finance attendant" value={financeAttendantUid} onChange={e=>setFinanceAttendantUid(e.target.value)} disabled={attendantsLoading||financeAttendants.length===0} style={{display:"block",width:"100%",boxSizing:"border-box",marginTop:5}}>
    <option value="">{attendantsLoading?"Loading registered people…":"Select a registered Finance attendant"}</option>
    {financeAttendants.map(item=><option key={item.uid} value={item.uid}>{item.displayName} · {item.sourceCollection==="employees"?"Employee Register":"Member Register"}{item.engagementType?" · "+item.engagementType:""}</option>)}
   </select>
  </label>
  {financeAttendants.length===0&&!attendantsLoading&&<p role="alert">No active Employee / Member Register entries were returned. Refresh the list after correcting the register.</p>}
  <button type="button" style={{...button,background:"#4b5563"}} disabled={attendantsLoading||busy} onClick={loadFinanceAttendants}>Refresh Finance attendant register</button>

  <label style={{display:"block",maxWidth:440,marginTop:12}}>Authoriser email (current Executive Director or active ED delegate)<input aria-label="Payment Sheet authoriser email" type="email" required value={authoriserEmail} onChange={e=>setAuthoriserEmail(e.target.value)} style={{display:"block",width:"100%",boxSizing:"border-box"}}/></label>
  <p>The Gateway verifies this email against the current Employee Register and the Executive Director’s active Payment Sheet delegation. An undelegated, expired or revoked appointment is rejected before any signer or owner invitation is sent.</p>
 main
  <h4>Payees (signers)</h4>
  <div style={{display:"grid",gap:10}}>
   {rows.map((row,index)=><div key={index} style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:8,alignItems:"end",borderTop:"1px solid var(--border)",paddingTop:10}}>
    <label>Payee / signer email<input aria-label={"Payee / signer email "+(index+1)} type="email" value={row.email} onChange={e=>update(index,"email",e.target.value)} style={{display:"block",width:"100%",boxSizing:"border-box"}}/></label>
    <label>Method for this payee<select aria-label={"Payee payment method "+(index+1)} value={row.paymentMethod} onChange={e=>update(index,"paymentMethod",e.target.value)} style={{display:"block",width:"100%",boxSizing:"border-box"}}><option value="">Select method</option><option value="bank_account">Bank transfer</option><option value="mobile_money">Mobile money</option></select></label>
    <label>Number of days<input aria-label={"Days "+(index+1)} type="number" min="1" max={MAX_DAYS} step="1" value={row.days} onChange={e=>update(index,"days",e.target.value)} style={{display:"block",width:"100%",boxSizing:"border-box"}}/></label>
    <label>Daily amount (TZS)<input aria-label={"Daily amount "+(index+1)} type="text" inputMode="decimal" placeholder="0.00" value={row.dailyAmount} onChange={e=>update(index,"dailyAmount",e.target.value)} style={{display:"block",width:"100%",boxSizing:"border-box"}}/></label>
    <button type="button" style={{...button,background:"#6b7280"}} disabled={rows.length===1} onClick={()=>removeRow(index)}>Remove</button>
    <strong style={{gridColumn:"1 / -1"}} data-testid={"payment-sheet-row-total-"+(index+1)}>Calculated total: {rowTotalMinor(row)>0?moneyFromMinor(rowTotalMinor(row)):"—"} TZS</strong>
   </div>)}
  </div>
  {hasDuplicateEmails&&<p role="alert" style={{color:"var(--danger,#b91c1c)"}}>Each signer must have a unique email address.</p>}
  <p data-testid="payment-sheet-grand-total"><strong>Overall calculated total: {moneyFromMinor(sheetTotalMinor)} TZS</strong></p>
  <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:12}}>
   <button type="button" style={button} disabled={rows.length>=10||busy} onClick={addRow}>Add payee</button>
 feat/payment-sheet-row-authorisation-20261227
   {rowsReady&&<button type="button" style={button} data-testid="payment-sheet-send" disabled={busy||!financeAttendantUid||!totalsSafe||!declaration||(dataMode==="ACTUAL"&&!actualConfirmed)} onClick={submit}>{busy?"Creating and sending…":"Send signature requests"}</button>}
  </div>
  {error&&<p role="alert" style={{color:"var(--error,var(--text))"}}>{error}</p>}
  {result&&<div role="status"><strong>Signature requests submitted.</strong><p>Overall total: {moneyFromMinor(Number.isSafeInteger(Number(result.totalAmountMinorUnits))?Number(result.totalAmountMinorUnits):Math.round(Number(result.totalAmount??0)*100)||sheetTotalMinor)} TZS</p><p>Payment sheet: {result.id}</p>{result.financeAttendant&&<p>Finance attendant: {result.financeAttendant.displayName} · {result.financeAttendant.sourceCollection==="employees"?"Employee Register":"Member Register"}{result.financeAttendant.engagementType?" · "+result.financeAttendant.engagementType:""}</p>}<p>Dispatch: {result.dispatch?.status||"submitted"}</p><ul>{result.signers?.map(row=><li key={row.signerId}>{row.email}: {row.dailyAmount} × {row.days} = {row.total} TZS</li>)}</ul></div>}

   {rowsReady&&<button type="button" style={button} data-testid="payment-sheet-send" disabled={busy||!totalsSafe||!declarationAccepted||!declarationAcceptedAt||!emailPattern.test(authoriserEmail.trim().toLowerCase())||(dataMode==="ACTUAL"&&!actualConfirmed)} onClick={submit}>{busy?"Creating and sending…":"Send signature requests"}</button>}
  </div>
  {error&&<p role="alert" style={{color:"var(--danger,#b91c1c)"}}>{error}</p>}
  {result&&<div role="status"><strong>Signature requests submitted.</strong><p>Overall total: {moneyFromMinor(Number.isSafeInteger(Number(result.totalAmountMinorUnits))?Number(result.totalAmountMinorUnits):Math.round(Number(result.totalAmount??0)*100)||sheetTotalMinor)} TZS</p><p>Payment sheet: {result.id}</p><p>Dispatch: {result.dispatch?.status||"submitted"}</p><ul>{result.signers?.map(row=><li key={row.signerId}>{row.email}: {row.dailyAmount} × {row.days} = {row.total} TZS</li>)}</ul></div>}
 main
 </section>;
}
