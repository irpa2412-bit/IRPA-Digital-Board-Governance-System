export async function requestPaymentPaletteAuthority({gateway,token,fetchImpl=fetch,timeoutMs=8000}={}) {
 const origin=String(gateway||"").replace(/\\/+$/,"");
 if(!origin)throw Object.assign(new Error("The secure Gateway URL is not configured."),{code:"PAYMENT_SHEET_GATEWAY_UNAVAILABLE"});
 if(!String(token||"").trim())throw Object.assign(new Error("A signed-in account is required to verify confidential palette access."),{code:"PAYMENT_SHEET_AUTH_REQUIRED"});
 const controller=new AbortController();
 let timer;
 try{
  const timeout=new Promise((_,reject)=>{
   timer=setTimeout(()=>{
    controller.abort();
    reject(Object.assign(new Error("The confidential palette authority check timed out. Retry the check; this is not an authorization denial."),{code:"PAYMENT_SHEET_PALETTE_AUTHORITY_TIMEOUT"}));
   },timeoutMs);
  });
  const request=fetchImpl(origin+"/api/payment-sheets/palette-access",{
   headers:{Authorization:"Bearer "+token,Accept:"application/json"},
   credentials:"omit",cache:"no-store",signal:controller.signal
  });
  const response=await Promise.race([request,timeout]);
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result.ok!==true){
   const error=new Error(String(result.error||"The Gateway could not verify confidential palette authority."));
   error.status=response.status;
   error.code=String(result.code||"PAYMENT_SHEET_PALETTE_AUTHORITY_UNAVAILABLE");
   throw error;
  }
  return {status:result.allowed===true?"allowed":"denied",role:String(result.authorityRole||"")};
 }catch(error){
  if(error?.code==="PAYMENT_SHEET_PALETTE_AUTHORITY_TIMEOUT")throw error;
  if(error?.name==="AbortError")throw Object.assign(new Error("The confidential palette authority check timed out. Retry the check; this is not an authorization denial."),{code:"PAYMENT_SHEET_PALETTE_AUTHORITY_TIMEOUT"});
  if(error?.status||error?.code)throw error;
  throw Object.assign(new Error("The Gateway could not be reached to verify confidential palette authority. Retry the check; access has not been denied."),{code:"PAYMENT_SHEET_PALETTE_AUTHORITY_UNAVAILABLE",cause:error});
 }finally{
  if(timer)clearTimeout(timer);
 }
}
