export function resolvePaymentSheetRoute(search="") {
 const params=new URLSearchParams(String(search||""));
 const signerToken=String(params.get("paymentSignerToken")||"").trim();
 const ownerSheetId=String(params.get("paymentOwnerSheet")||"").trim();
 const oversightSheetId=String(params.get("paymentOversightSheet")||"").trim();
 const requesterSheetId=String(params.get("paymentRequesterSheet")||"").trim();
 const deliveryToken=String(params.get("paymentDelivery")||"").trim();
 const routeKeys=["paymentSignerToken","paymentOwnerSheet","paymentOversightSheet","paymentRequesterSheet","paymentDelivery"];
 if(routeKeys.some(key=>params.getAll(key).length>1))return {mode:"invalid"};
 const selected=[signerToken,ownerSheetId,oversightSheetId,requesterSheetId,deliveryToken].filter(Boolean).length;
 if(selected>1)return {mode:"invalid"};
 if(signerToken)return {mode:"signer",signerToken};
 if(ownerSheetId)return {mode:"owner",ownerSheetId};
 if(oversightSheetId)return {mode:"oversight",sheetId:oversightSheetId};
 if(requesterSheetId)return {mode:"requester",sheetId:requesterSheetId};
 if(deliveryToken){
  const parts=deliveryToken.split(".");
  if(parts.length!==2||!(/^[A-Za-z0-9_-]{8,80}$/.test(parts[0]))||!(parts[1]==="compiled"||/^[A-Za-z0-9_-]{1,100}$/.test(parts[1])))return {mode:"invalid"};
  return {mode:"delivery",sheetId:parts[0],documentId:parts[1]};
 }
 return null;
}

export function resolvePaymentEmailSigningRoute(token="") {
 const value=String(token||"").trim();
 const ownerPrefix="irpa-payment-owner.";
 const signerPrefix="irpa-payment-signer.";
 if(value.startsWith(ownerPrefix)){
  const ownerSheetId=value.slice(ownerPrefix.length);
  return /^[A-Za-z0-9_-]{8,80}$/.test(ownerSheetId)?{mode:"owner",ownerSheetId}:{mode:"invalid"};
 }
 if(value.startsWith(signerPrefix)){
  const parts=value.slice(signerPrefix.length).split(".");
  if(parts.length!==3||!(/^[A-Za-z0-9_-]{8,80}$/.test(parts[0]))||!(/^[A-Za-z0-9_-]{1,100}$/.test(parts[1]))||!(/^[A-Za-z0-9_-]{16,256}$/.test(parts[2])))return {mode:"invalid"};
  return {mode:"signer",signerToken:parts.join(".")};
 }
 return null;
}
