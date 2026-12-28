export function resolvePaymentEmailSigningRoute(token="") {
 const value=String(token||"").trim();
 const ownerPrefix="irpa-payment-owner.";
 const signerPrefix="irpa-payment-signer.";
 const authoriserPrefix="irpa-payment-authoriser.";
 if(value.startsWith(authoriserPrefix)){
  const parts=value.slice(authoriserPrefix.length).split(".");
  const sheetId=parts[0]||"";
  if(!/^[A-Za-z0-9_-]{8,80}$/.test(sheetId)||parts.length>2)return {mode:"invalid"};
  // Historic bearer suffixes are retained only for URL compatibility and never grant access.
  if(parts.length===2&&!/^[a-f0-9]{64}$/i.test(parts[1]))return {mode:"invalid"};
  return {mode:"authoriser",sheetId};
 }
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
