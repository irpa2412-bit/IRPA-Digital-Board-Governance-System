import { importPublicKeyJwk, verifyCryptographicEvidence } from "./cryptographicGate.mjs";
import { sha256Hex } from "./util.mjs";

export async function verifyCanonicalSignatureEnvelope(ctx,envelopeId){
  const envelope=await ctx.meta.get("envelopes",envelopeId);
  if(!envelope||envelope.status!=="Completed"||!envelope.completion?.finalHash||!envelope.completion?.primaryStorageId)
    return{ok:false,error:"Canonical Gateway envelope is not completed."};
  const signers=Array.isArray(envelope.signers)?envelope.signers:[];
  if(!signers.length||signers.some(s=>{
    const hasUid=Boolean(s?.uid);
    const hasEmailIdentity=s?.identityType==="email-link"&&/^[0-9a-f]{64}$/.test(String(s?.emailHash||""));
    return s?.status!=="Signed"||!s?.signedAt||(!hasUid&&!hasEmailIdentity);
  }))return{ok:false,error:"Canonical Gateway signer quorum is incomplete."};
  const bytes=await ctx.storage.get(envelope.completion.primaryStorageId);
  if(!bytes)return{ok:false,error:"Canonical signed PDF is unavailable."};
  const finalHash=await sha256Hex(bytes);
  if(finalHash!==envelope.completion.finalHash)return{ok:false,error:"Canonical signed PDF hash does not match the completion record."};
  const evidenceIds=Array.isArray(envelope.completion.cryptographicEvidenceIds)?envelope.completion.cryptographicEvidenceIds:[];
  if(evidenceIds.length!==signers.length||new Set(evidenceIds).size!==signers.length)return{ok:false,error:"Cryptographic evidence does not cover every required signer."};
  const rows=await ctx.meta.list("cryptographicEvidence");
  for(const signer of signers){
    const signerUid=signer.uid||null;
    const signerIdentityType=String(signer.identityType||(signerUid?"account":"")).trim();
    const signerIdentityHash=String(signer.emailHash||"").toLowerCase()||null;
    const evidence=(rows||[]).find(row=>row?.evidenceId&&evidenceIds.includes(row.evidenceId)&&row.envelopeId===envelope.id&&row.documentHash===finalHash&&(
      signerUid?row.signerUid===signerUid:
      row.signerUid==null&&row.signerIdentityType==="email-link"&&row.signerIdentityHash===signerIdentityHash
    ));
    if(!evidence)return{ok:false,error:"A required signer's cryptographic evidence is missing."};
    try{
      const publicKey=await importPublicKeyJwk(evidence.publicKeyJwk);
      if(!await verifyCryptographicEvidence(evidence,{documentHash:finalHash,signerUid,signerIdentityType,signerIdentityHash,publicKey}))
        return{ok:false,error:"A required signer's cryptographic evidence failed verification."};
      const payload=JSON.parse(evidence.canonicalPayload||"{}");
      const signatureHash=await sha256Hex(String(signer.signatureValue||""));
      if(payload.envelopeId!==envelope.id||payload.signerId!==signer.id||payload.signatureHash!==signatureHash)
        return{ok:false,error:"Cryptographic evidence does not bind to the canonical signer record."};
      if(signerUid&&payload.signerUid!==signerUid)
        return{ok:false,error:"Cryptographic evidence is bound to a different signer UID."};
      if(!signerUid&&(payload.signerIdentityType!=="email-link"||payload.signerIdentityHash!==signerIdentityHash))
        return{ok:false,error:"Cryptographic evidence is bound to a different email-link signer identity."};
    }catch{return{ok:false,error:"A required signer's cryptographic evidence could not be verified."};}
  }
  const lastSignerId=envelope.completion.lastSignedBySignerId;
  const lastSignerUid=envelope.completion.lastSignedByUid;
  const lastSigner=lastSignerId?signers.find(s=>s.id===lastSignerId&&s.status==="Signed"):
    signers.find(s=>s.uid&&s.uid===lastSignerUid&&s.status==="Signed");
  if(!lastSigner)return{ok:false,error:"Canonical completion does not identify the final signer."};
  return{ok:true,envelope,finalHash,lastSignedByUid:lastSigner.uid||null,lastSignedBySignerId:lastSigner.id};
}
