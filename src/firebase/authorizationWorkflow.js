import { collection, doc, getDoc, getDocs, query, runTransaction, serverTimestamp, where } from "firebase/firestore";
import { auth, db } from "./config";
import { workflowLinks } from "./workflowLinks";
import { getGoogleDriveGatewayUrl } from "./gatewayUrl";
import { validateSignaturePrerequisiteDeclaration } from "../authorization/signaturePrerequisiteDeclaration.mjs";
const WORKFLOW="Authorization";const MODULE="Authorization & Approvals";const TERMINAL=["Completed","Rejected"];
const ROLES={approver:["Executive Director"],implementer:["Executive Director","Director Finance & Administration","Finance Manager","Operations Manager","Programme/Technical Officer","Director Human Resources","HR Manager"]};
export async function getAuthorizationApproverOptions({portal,docType}){const user=auth.currentUser;if(!user)throw new Error("Authentication is required.");const token=await user.getIdToken();let sessionId="";try{sessionId=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}const url=new URL(getGoogleDriveGatewayUrl()+"/api/authorization/approver-options");url.searchParams.set("portal",portal);url.searchParams.set("docType",docType);url.searchParams.set("initiatorUid",user.uid);const response=await fetch(url.toString(),{method:"GET",headers:{Authorization:"Bearer "+token,...(sessionId?{"x-irpa-access-session":sessionId}:{})},cache:"no-store"});const result=await response.json().catch(()=>({}));if(!response.ok||result.ok===false)throw new Error(result.error||"Unable to resolve authorisers from the current ED delegation register.");return result.approvers||[]}
function uid(){return auth.currentUser?.uid||null}function email(){return auth.currentUser?.email||null}function actorData(){return{uid:uid(),email:email()}}function list(v){return Array.from(new Set((Array.isArray(v)?v:String(v||"").split(",")).map(x=>String(x).trim()).filter(Boolean)))}
function audit(action,recordId,details={}){const a=actorData();return{action,collection:"workflowActions",recordId,details,actorUid:a.uid,actorEmail:a.email,createdAt:serverTimestamp()}}
function event(status,from,action,reason=""){return{status,from:from||null,action,reason:reason||null,actorUid:uid(),actorEmail:email(),at:new Date().toISOString()}}
export function readAuthorizationSignatureDeclaration(record){if(record?.signatureDeclaration?.type)return validateSignaturePrerequisiteDeclaration(record.signatureDeclaration);if(record?.signatureRequired===true)return Object.freeze({type:"Requires external signature",externalSignerName:null,externalSignerRole:null,externalSignerEmail:null,legacy:true});return Object.freeze({type:"Internal completion",externalSignerName:null,externalSignerRole:null,externalSignerEmail:null,legacy:true});}
function reference(){return`IRPA-AUTH-${new Date().getFullYear()}-${Date.now().toString().slice(-8)}`}
export async function getAuthorizationWorkflows(){const actor=uid();if(!actor)throw new Error("Authentication is required.");const adminSnap=await getDoc(doc(db,"adminProfiles",actor));const isAdmin=adminSnap.exists()&&adminSnap.data().active===true;/* Keep the query on a single indexed field. The workflow type is filtered client-side so ED inbox reads do not depend on a compound module/type/timestamp index. */const q=isAdmin?query(collection(db,"workflowActions"),where("module","==",MODULE)):query(collection(db,"workflowActions"),where("involvedUids","array-contains",actor));const snap=await getDocs(q);return snap.docs.map(d=>{const data=d.data();return{id:d.id,...data,signatureDeclaration:readAuthorizationSignatureDeclaration(data)}}).filter(r=>r.workflowType===WORKFLOW&&r.module===MODULE).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0))}
async function authorizationGateway(path,{method="GET",body,idempotencyKey}={}){
 const user=auth.currentUser;if(!user)throw new Error("Authentication is required.");
 const token=await user.getIdToken();let sessionId="";
 try{sessionId=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
 const response=await fetch(getGoogleDriveGatewayUrl()+path,{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...(sessionId?{"x-irpa-access-session":sessionId}:{}),...(idempotencyKey?{"Idempotency-Key":idempotencyKey}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),cache:"no-store"});
 const result=await response.json().catch(()=>({}));
 if(!response.ok||result.ok===false)throw new Error(result.error||"The Authorization & Approvals Gateway request failed.");
 return result;
}
export async function getAuthorizationArchives(){const result=await authorizationGateway("/api/authorization-workflow/archives");return result.archives||[]}
export async function createAuthorizationWorkflow(input){
 const actor=uid();if(!actor)throw new Error("Authentication is required.");
 if(!String(input.title||"").trim()||!String(input.justification||"").trim())throw new Error("Title and justification are required.");
 const requiredText=["requestedAction","authorityBasis","requestCategory","decisionAuthority"].filter(k=>!String(input[k]||"").trim());
 if(requiredText.length)throw new Error("The governance request is incomplete: "+requiredText.join(", ")+" are required.");
 if(!input.approverUid)throw new Error("A named authoriser is required.");
 const signatureDeclaration=validateSignaturePrerequisiteDeclaration(input.signatureDeclaration);
 if(input.approverUid!==actor&&!input.approverDelegationId&&input.approverAuthorityRole!=="Executive Director")throw new Error("The selected authoriser must be the current Executive Director or hold a current ED-issued delegation for this request.");
 if(input.approverUid===actor)throw new Error("Self-approval is prohibited. The requester cannot be the approver.");
 const idempotencyKey=String(input.idempotencyKey||crypto.randomUUID());const result=await authorizationGateway("/api/authorization-workflow/create",{method:"POST",idempotencyKey,body:{input:{...input,signatureDeclaration}}});
 return result.id;
}
export async function transitionAuthorization(id,next,reason=""){export async function getAuthorizationCheckerAssignments(){const result=await authorizationGateway("/api/authorization-workflow/checker-assignments");return result.assignments||[]}
export async function assignAuthorizationChecker(id,checkerUid){if(!id||!checkerUid)throw new Error("An authorisation request and checker are required.");const result=await authorizationGateway("/api/authorization-workflow/"+encodeURIComponent(id)+"/assign-checker",{method:"POST",body:{checkerUid}});return result.record}
export async function transitionAuthorization(id,next,reason=""){
 const actor=uid();if(!actor)throw new Error("Authentication is required.");
 if(!id||!next)throw new Error("A workflow record and target stage are required.");
 const decision=typeof reason==="string"?{reason}:((reason&&typeof reason==="object")?reason:{});
 const result=await authorizationGateway("/api/authorization-workflow/"+encodeURIComponent(id)+"/transition",{method:"POST",body:{next,decision}});
 return result.record;
}
export{ROLES};
