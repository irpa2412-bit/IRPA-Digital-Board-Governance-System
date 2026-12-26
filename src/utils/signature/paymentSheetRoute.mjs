export function resolvePaymentSheetRoute(search="") {
 const params=new URLSearchParams(String(search||""));
 const signerToken=String(params.get("paymentSignerToken")||"").trim();
 const ownerSheetId=String(params.get("paymentOwnerSheet")||"").trim();
 const oversightSheetId=String(params.get("paymentOversightSheet")||"").trim();
 const financeSheetId=String(params.get("paymentFinanceSheet")||"").trim();
 const selected=[signerToken,ownerSheetId,oversightSheetId,financeSheetId].filter(Boolean).length;
 if(selected>1)return {mode:"invalid"};
 if(signerToken)return {mode:"signer",signerToken};
 if(ownerSheetId)return {mode:"owner",ownerSheetId};
 if(oversightSheetId)return {mode:"oversight",sheetId:oversightSheetId};
 if(financeSheetId)return {mode:"finance",financeSheetId};
 return null;
}
