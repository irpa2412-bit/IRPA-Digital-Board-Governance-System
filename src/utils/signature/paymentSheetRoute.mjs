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
