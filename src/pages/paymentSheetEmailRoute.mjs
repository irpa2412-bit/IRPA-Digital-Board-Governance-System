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

export function resolvePaymentEmailSigningRoute(token="") {
 const value=String(token||"").trim();
 const ownerPrefix="irpa-payment-owner.";
 const signerPrefix="irpa-payment-signer.";
 const deliveryPrefix="irpa-payment-delivery.";
 const financeCompiledPrefix="irpa-payment-finance-compiled.";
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
 if(value.startsWith(deliveryPrefix)){
  const parts=value.slice(deliveryPrefix.length).split(".");
  if(parts.length!==2||!(/^[A-Za-z0-9_-]{8,80}$/.test(parts[0]))||!(/^[A-Za-z0-9_-]{1,100}$/.test(parts[1])))return {mode:"invalid"};
  return {mode:"delivery",sheetId:parts[0],documentId:parts[1]};
 }
 if(value.startsWith(financeCompiledPrefix)){
  const sheetId=value.slice(financeCompiledPrefix.length);
  return /^[A-Za-z0-9_-]{8,80}$/.test(sheetId)?{mode:"delivery",sheetId,documentId:"compiled"}:{mode:"invalid"};
 }
 if(value.startsWith(signerPrefix)){
  const parts=value.slice(signerPrefix.length).split(".");
  if(parts.length!==3||!(/^[A-Za-z0-9_-]{8,80}$/.test(parts[0]))||!(/^[A-Za-z0-9_-]{1,100}$/.test(parts[1]))||!(/^[A-Za-z0-9_-]{16,256}$/.test(parts[2])))return {mode:"invalid"};
  return {mode:"signer",signerToken:parts.join(".")};
 }
 return null;
}
