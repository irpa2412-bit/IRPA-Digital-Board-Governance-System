import { auth } from "./config";
import { getGoogleDriveGatewayUrl } from "./gatewayUrl";

async function call(path, payload) {
  const user=auth.currentUser;
  if(!user) throw new Error("Sign in again before submitting a financial authorisation.");
  const token=await user.getIdToken();
  let sessionId="";
  try { sessionId=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim(); } catch {}
  const response=await fetch(getGoogleDriveGatewayUrl()+path,{
    method:"POST",
    headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...(sessionId?{"x-irpa-access-session":sessionId}:{})},
    body:JSON.stringify(payload)
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(result.error||"The Worker refused the financial authorisation action.");
  return result;
}

export function submitFinanceApproval(payload) {
  return call("/api/finance/approval",payload);
}
export function submitProcurementPoApproval(requestId) {
  return call("/api/procurement/po/approval",{requestId});
}
export function initiateProcurementPo(requestId) {
  return call("/api/procurement/po/initiate",{requestId});
}

export async function getProcurementPoApprovers() {
  const user=auth.currentUser;
  if(!user) throw new Error("Sign in again before viewing PO approvers.");
  const token=await user.getIdToken();
  let sessionId="";
  try { sessionId=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim(); } catch {}
  const response=await fetch(getGoogleDriveGatewayUrl()+"/api/procurement/po/approvers",{
    method:"GET",headers:{Authorization:"Bearer "+token,...(sessionId?{"x-irpa-access-session":sessionId}:{})}
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(result.error||"Unable to resolve current PO approvers.");
  return result.approvers||[];
}

async function readTasks(path) {
  const user=auth.currentUser;
  if(!user) throw new Error("Sign in again before loading approval tasks.");
  const token=await user.getIdToken();
  let sessionId="";
  try { sessionId=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim(); } catch {}
  const response=await fetch(getGoogleDriveGatewayUrl()+path,{method:"GET",headers:{Authorization:"Bearer "+token,...(sessionId?{"x-irpa-access-session":sessionId}:{})}});
  const result=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(result.error||"Unable to load Worker approval tasks.");
  return result.tasks||[];
}
export function getFinanceApprovalTasks(){return readTasks("/api/finance/approval/tasks");}
export function getProcurementPoTasks(){return readTasks("/api/procurement/po/tasks");}
