export function resolvePaymentSheetRoute(search="") {
 const params=new URLSearchParams(String(search||""));
 const signerToken=String(params.get("paymentSignerToken")||"").trim();
 const ownerSheetId=String(params.get("paymentOwnerSheet")||"").trim();
 const oversightSheetId=String(params.get("paymentOversightSheet")||"").trim();
 const requesterSheetId=String(params.get("paymentRequesterSheet")||"").trim();
 const routeKeys=["paymentSignerToken","paymentOwnerSheet","paymentOversightSheet","paymentRequesterSheet"];
 if(routeKeys.some(key=>params.getAll(key).length>1))return {mode:"invalid"};
 const selected=[signerToken,ownerSheetId,oversightSheetId,requesterSheetId].filter(Boolean).length;
 if(selected>1)return {mode:"invalid"};
 if(signerToken)return {mode:"signer",signerToken};
 if(ownerSheetId)return {mode:"owner",ownerSheetId};
 if(oversightSheetId)return {mode:"oversight",sheetId:oversightSheetId};
 if(requesterSheetId)return {mode:"requester",sheetId:requesterSheetId};
 return null;
}

export function buildPaymentRequesterRouteUrl(sheetId="") {
 const id=String(sheetId||"").trim();
 if(!/^[A-Za-z0-9_-]{8,80}$/.test(id))throw new Error("A valid Payment Sheet ID is required to open the requester workflow.");
 const params=new URLSearchParams();
 params.set("portal","Signature Platform");
 params.set("paymentRequesterSheet",id);
 return "/?"+params.toString();
}

export function resolvePaymentEmailSigningRoute(token="") {
 const value=String(token||"").trim();
 const ownerPrefix="irpa-payment-owner.";
 const signerPrefix="irpa-payment-signer.";
 const authoriserPrefix="irpa-payment-authoriser.";
 if(value.startsWith(ownerPrefix)){
  const ownerSheetId=value.slice(ownerPrefix.length);
  return /^[A-Za-z0-9_-]{8,80}$/.test(ownerSheetId)?{mode:"owner",ownerSheetId}:{mode:"invalid"};
 }
 if(value.startsWith(authoriserPrefix)){
  const parts=value.slice(authoriserPrefix.length).split(".");
  if(parts.length!==2||!(/^[A-Za-z0-9_-]{8,80}$/.test(parts[0]))||!(/^[a-f0-9]{64}$/i.test(parts[1])))return {mode:"invalid"};
  return {mode:"authoriser",authoriserToken:parts.join(".")};
 }
 if(value.startsWith(signerPrefix)){
  const parts=value.slice(signerPrefix.length).split(".");
  if(parts.length!==3||!(/^[A-Za-z0-9_-]{8,80}$/.test(parts[0]))||!(/^[A-Za-z0-9_-]{1,100}$/.test(parts[1]))||!(/^[A-Za-z0-9_-]{16,256}$/.test(parts[2])))return {mode:"invalid"};
  return {mode:"signer",signerToken:parts.join(".")};
 }
 return null;
}
/**
 * The requester return link is an authenticated, owner-only workflow entry.
 * It may bypass the general operating-authority selector, but never Firebase
 * authentication, application profile resolution, or Gateway requester checks.
 */
export function shouldOpenPaymentSheetRequesterEntry(search="", context={}) {
 const params=new URLSearchParams(String(search||""));
 const route=resolvePaymentSheetRoute(params);
 if(route?.mode!=="requester")return false;
 if(!context.user?.uid||!context.profile)return false;
 if(String(context.profile.uid||"")!==String(context.user.uid))return false;
 if(params.getAll("portal").length!==1||params.get("portal")!=="Signature Platform")return false;
 if(context.profile.authorizationType==="signer")return false;
 if(["PASSWORD_SETUP_PENDING","PROVISIONING_PENDING"].includes(String(context.invitationState||"")))return false;
 // Preserve explicit signing and invitation entry routes if parameters collide.
 if(["gatewayToken","emailSignToken","signEnvelope","memberInvite","invitationToken"].some(key=>params.has(key)))return false;
 return true;
}
