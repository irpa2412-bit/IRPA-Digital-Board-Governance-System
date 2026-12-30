import React,{useCallback,useEffect,useState}from"react";
import{auth}from"../firebase/config";
import{getGoogleDriveGatewayUrl}from"../firebase/gatewayUrl";
import KcbBankTransferWorkspace from "./KcbBankTransferWorkspace.jsx";

export default function BankOperationsOperatorAccess(){
 const[access,setAccess]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const user=auth.currentUser;if(!user){setAccess(null);return;}
   const token=await user.getIdToken();
   const response=await fetch(gateway+"/api/kcb-bank-transfer/bank-operations/my-access",{headers:{Authorization:"Bearer "+token}});
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw Object.assign(new Error(data.error||"Unable to verify bank-operation access."),{code:data.code,status:response.status});
   setAccess(data);
  }catch(e){
   if(e.code==="BANK_OPERATIONS_2FA_REQUIRED")setAccess({requiresTwoFactor:true});
   else if(e.status===403||e.status===404)setAccess(null);
   else setError(e.message||"Unable to verify bank-operation access.");
  }finally{setLoading(false);}
 },[gateway]);
 useEffect(()=>{load();},[load]);
 if(loading)return <section className="panel" aria-label="Bank operation access"><p>Checking bank-operation access…</p></section>;
 if(!access&&!error)return null;
 if(access?.requiresTwoFactor&&!access.allowed)return <section className="panel" aria-labelledby="bank-operations-mfa-required"><h2 id="bank-operations-mfa-required">Bank Operations — 2FA required</h2><p>This account has bank-operation access assigned or is authorised through Finance, but the current sign-in has not completed Firebase two-factor authentication. Sign out, sign in again using an enrolled second factor, and return here.</p></section>;
 if(!access?.allowed)return error?<section className="panel" role="alert"><p>{error}</p></section>:null;
 return <section className="panel" aria-label="Assigned bank operations workspace"><div className="panel-header"><div><h2>Bank Operations Workspace</h2><p className="panel-description">Access type: {access.accessType}. Every bank operation is rechecked by the Gateway and requires a completed Firebase MFA sign-in.</p></div></div><KcbBankTransferWorkspace/></section>;
}
