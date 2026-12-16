import React,{useEffect,useState}from"react";
import{auth}from"../firebase/config";
import{getIdToken}from"firebase/auth";
import{getGoogleDriveGatewayUrl,getTrialGoogleDriveGatewayUrl}from"../firebase/gatewayUrl";
import{IRPA_DOCUMENT_GOVERNANCE_TIERS}from"../documents/irpaDocumentTypes.mjs";
const types=[...IRPA_DOCUMENT_GOVERNANCE_TIERS.tier1,...IRPA_DOCUMENT_GOVERNANCE_TIERS.tier2,...IRPA_DOCUMENT_GOVERNANCE_TIERS.tier3];
function gateway(){return window.sessionStorage.getItem("irpaDataEnvironment")==="TRIAL"?getTrialGoogleDriveGatewayUrl():getGoogleDriveGatewayUrl()}
export default function DocumentGovernanceRightsEditor({subjectUid="",recordType="",selectedAuthority="",admin=false}){
 const[rights,setRights]=useState({}),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const canEdit=selectedAuthority==="Executive Director"||admin===true;
 useEffect(()=>{let active=true;(async()=>{if(!subjectUid||recordType!=="EMPLOYEE"){setRights({});return}try{const token=await getIdToken(auth.currentUser);const sessionId=window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"";const r=await fetch(gateway()+"/api/document-governance/rights?uid="+encodeURIComponent(subjectUid),{headers:{Authorization:"Bearer "+token,...(sessionId?{"x-irpa-access-session":sessionId}:{})}});const data=await r.json();if(!r.ok)throw new Error(data.error||"Unable to load request rights.");if(active)setRights(data.rights?.rights||{})}catch(e){if(active)setError(e.message)}})();return()=>{active=false}},[subjectUid,recordType]);
 if(recordType!=="EMPLOYEE")return null;
 const toggle=type=>setRights(old=>({...old,[type]:!old[type]}));
 const save=async()=>{setBusy(true);setError("");setMessage("");try{const token=await getIdToken(auth.currentUser);const sessionId=window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"";const r=await fetch(gateway()+"/api/document-governance/rights",{method:"PUT",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token,...(sessionId?{"x-irpa-access-session":sessionId}:{})},body:JSON.stringify({uid:subjectUid,rights})});const data=await r.json();if(!r.ok)throw new Error(data.error||"Unable to save request rights.");setMessage("Per-employee document request rights saved.")}catch(e){setError(e.message)}finally{setBusy(false)}};
 return <section className="panel"><h3>Document Governance · Employee request rights</h3><p className="panel-description">Rights are assigned to this employee individually, not inherited from job title. Board Secretary request and authorisation access is always denied by the Gateway.</p>{error&&<p role="alert" className="error-message">{error}</p>}{message&&<p role="status" className="success-message">{message}</p>}<div className="form-grid">{types.map(type=><label key={type} className="form-field"><input type="checkbox" checked={rights[type]===true} disabled={!canEdit} onChange={()=>toggle(type)}/> {type}</label>)}</div>{canEdit&&<button type="button" disabled={busy||!subjectUid} onClick={save}>{busy?"Saving…":"Save employee request rights"}</button>}</section>;
}
