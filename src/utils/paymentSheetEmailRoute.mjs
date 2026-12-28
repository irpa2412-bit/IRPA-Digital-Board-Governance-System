export function resolvePaymentEmailSigningRoute(token="") {
 const value=String(token||"").trim();
 const ownerPrefix="irpa-payment-owner.";
 const signerPrefix="irpa-payment-signer.";
 const authoriserPrefix="irpa-payment-authoriser.";
 if(value.startsWith(authoriserPrefix))return {mode:"invalid"};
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
