import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const METHODS = new Set(["mobile_money", "bank_account"]);
const CURRENCIES = /^[A-Z]{3}$/;
const HEX = /^[a-f0-9]{64}$/i;
const clean = value => String(value ?? "").trim();
const fail = (message, status=400, code="PAYMENT_SHEET_INVALID") => Object.assign(new Error(message), {status,code});
const iso = value => new Date(value).toISOString();

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  return [...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,"0")).join("");
}

function decodeKey(value) {
  const text=clean(value);
  if(!/^[A-Za-z0-9_-]{43,44}$/.test(text)) throw fail("Payment particulars encryption is unavailable; the Gateway secret is not configured.",503,"PAYMENT_SHEET_ENCRYPTION_UNAVAILABLE");
  const raw=Uint8Array.from(atob(text.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
  if(raw.byteLength!==32) throw fail("Payment particulars encryption key must decode to exactly 32 bytes.",503,"PAYMENT_SHEET_ENCRYPTION_UNAVAILABLE");
  return raw;
}

export async function encryptPaymentParticulars(value, {secret,envelopeId,signerId,version=1}) {
  const key=await crypto.subtle.importKey("raw",decodeKey(secret),{name:"AES-GCM"},false,["encrypt"]);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const aad=new TextEncoder().encode([envelopeId,signerId,String(version)].join(":"));
  const plaintext=new TextEncoder().encode(JSON.stringify(value));
  const ciphertext=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad,tagLength:128},key,plaintext);
  return Object.freeze({algorithm:"AES-256-GCM",version,iv:[...iv].map(x=>x.toString(16).padStart(2,"0")).join(""),ciphertext:btoa(String.fromCharCode(...new Uint8Array(ciphertext))),aadVersion:1});
}

export async function decryptPaymentParticulars(record, {secret,envelopeId,signerId}) {
  if(record?.algorithm!=="AES-256-GCM"||!record.iv||!record.ciphertext) throw fail("Encrypted payment particulars are invalid.",409,"PAYMENT_SHEET_CIPHERTEXT_INVALID");
  const key=await crypto.subtle.importKey("raw",decodeKey(secret),{name:"AES-GCM"},false,["decrypt"]);
  const iv=Uint8Array.from(record.iv.match(/.{2}/g)||[],x=>parseInt(x,16));
  const aad=new TextEncoder().encode([envelopeId,signerId,String(record.version||1)].join(":"));
  const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv,additionalData:aad,tagLength:128},key,Uint8Array.from(atob(record.ciphertext),c=>c.charCodeAt(0)));
  return JSON.parse(new TextDecoder().decode(plain));
}

function validRect(rect) {
  return rect && Number.isInteger(Number(rect.page)) && Number(rect.page)>0 &&
    ["x","y","width","height"].every(k=>Number.isFinite(Number(rect[k]))) &&
    Number(rect.x)>=0 && Number(rect.y)>=0 && Number(rect.width)>0 && Number(rect.height)>0 &&
    Number(rect.x)+Number(rect.width)<=100 && Number(rect.y)+Number(rect.height)<=100;
}

export function validatePaymentSheetConfiguration(input) {
  if(input?.documentType!=="PAYMENT_SHEET") throw fail("Payment-sheet workflow must be explicitly selected.");
  if(!Array.isArray(input.sharedRegions)||!input.sharedRegions.length||input.sharedRegions.some(r=>!validRect(r))) throw fail("Mark every shared title, period, currency, heading and declaration region before sending.",422,"PAYMENT_SHEET_MASKING_REQUIRED");
  if(!Array.isArray(input.signers)||!input.signers.length) throw fail("At least one payment signer is required.");
  const seen=new Set();
  const signers=input.signers.map((row,index)=>{
    const signerId=clean(row.signerId);
    if(!signerId||seen.has(signerId)) throw fail("Every signer row requires a unique signer identity.");
    seen.add(signerId);
    if(!validRect(row.rowRegion)||!validRect(row.signatureField)) throw fail("Every signer requires a marked row and signature field.",422,"PAYMENT_SHEET_MASKING_REQUIRED");
    const amount=Number(row.amount);
    if(!Number.isFinite(amount)||amount<=0) throw fail("The payer must set a positive amount for every signer.");
    const currency=clean(row.currency).toUpperCase();
    if(!CURRENCIES.test(currency)) throw fail("Use a three-letter ISO currency code.");
    const paymentMethod=clean(row.paymentMethod);
    if(!METHODS.has(paymentMethod)) throw fail("Payment method must be mobile money or bank account.");
    return Object.freeze({
      signerId, rowIndex:index, rowRegion:row.rowRegion, signatureField:row.signatureField,
      amount, currency, paymentMethod,
      particularsMode:row.signerFillsOwnParticulars===true?"signer":"assigner",
      mobileNumberVerified:false, mobileVerifiedByUid:null, mobileVerifiedAt:null,
      particularsCiphertext:null, particularsVersion:0, signature:null, status:"PENDING",
      paidAt:null, paidByUid:null, paymentIdempotencyKey:null, flagged:false
    });
  });
  return Object.freeze({
    documentType:"PAYMENT_SHEET", title:clean(input.title), period:clean(input.period),
    sharedRegions:input.sharedRegions, totalsRevealed:input.totalsRevealed===true,
    signers, signingMode:"PARALLEL", status:"PREPARED"
  });
}

export function assertPayerControlledTermsUnchanged(previous, proposed) {
  for(const key of ["amount","currency","paymentMethod"]) {
    if(proposed[key]!==undefined && proposed[key]!==previous[key]) throw fail("The payer-set amount, currency and payment method are immutable to signers.",403,"PAYMENT_TERMS_LOCKED");
  }
  return true;
}

export function assertPaymentCanBeMarkedPaid(row) {
  if(row.status!=="SIGNED"||row.flagged===true||row.confirmed!==true) throw fail("Only signed, confirmed and unflagged rows can be paid.",409,"PAYMENT_ROW_NOT_PAYABLE");
  if(row.paymentMethod==="mobile_money" && row.mobileNumberVerified!==true) throw fail("Mobile number verification is required before payment.",409,"MOBILE_NUMBER_NOT_VERIFIED");
  if(row.status==="PAID"||row.paidAt||row.paymentIdempotencyKey) throw fail("This payment row has already been paid.",409,"PAYMENT_DUPLICATE_BLOCKED");
  return true;
}

export function updatePaymentParticulars(row, {particulars,actorUid,now=new Date(),afterSignature=false}) {
  if(!particulars||typeof particulars!=="object"||Array.isArray(particulars)) throw fail("Payment particulars are required.");
  const changed=JSON.stringify(row.particulars||null)!==JSON.stringify(particulars);
  if(!changed)return {...row,particularsChanged:false};
  return {
    ...row, particulars, particularsVersion:Number(row.particularsVersion||0)+1,
    mobileNumberVerified:false,mobileVerifiedByUid:null,mobileVerifiedAt:null,
    confirmed:false, status:afterSignature?"RESIGN_REQUIRED":row.status,
    audit:[...(row.audit||[]),{event:"PAYMENT_PARTICULARS_CHANGED",actorUid:String(actorUid||""),at:iso(now),requiresResigning:afterSignature}]
  };
}

export function verifyMobileNumber(row,{actorUid,registeredNameMatched,numberMatched,now=new Date()}) {
  if(row.paymentMethod!=="mobile_money") throw fail("Mobile verification applies only to mobile-money rows.");
  if(registeredNameMatched!==true||numberMatched!==true) throw fail("Manual verification must confirm both the number and registered name.",422,"MOBILE_VERIFICATION_INCOMPLETE");
  return {...row,mobileNumberVerified:true,mobileVerifiedByUid:String(actorUid||""),mobileVerifiedAt:iso(now)};
}

export function markPaymentRowPaid(row,{actorUid,idempotencyKey,now=new Date()}) {
  assertPaymentCanBeMarkedPaid(row);
  if(!clean(idempotencyKey)) throw fail("A unique payment idempotency key is required.");
  return {...row,status:"PAID",paidAt:iso(now),paidByUid:String(actorUid||""),paymentIdempotencyKey:String(idempotencyKey)};
}

export async function createIrreversibleSignerCopy({sourceBytes,originalHash,signer,sharedRegions,renderMaskedPdf}) {
  if(typeof renderMaskedPdf!=="function") throw fail("Secure raster masking engine is unavailable. Sending is blocked; original PDF fallback is prohibited.",503,"PAYMENT_SHEET_MASKING_ENGINE_UNAVAILABLE");
  const result=await renderMaskedPdf({sourceBytes:new Uint8Array(sourceBytes),signer,sharedRegions,allowedRegions:[...sharedRegions,signer.rowRegion,signer.signatureField],maskAllUnmarked:true,rasterizeBeforeMask:true,stripTextAndAttachments:true});
  if(!result?.bytes||result.irreversible!==true||result.sourceContentRemoved!==true||result.maskedAllUnmarked!==true) throw fail("The signer copy could not be proven irreversibly masked. Sending is blocked.",422,"PAYMENT_SHEET_MASKING_NOT_VERIFIED");
  const copyHash=await sha256Hex(result.bytes);
  if(copyHash===originalHash) throw fail("Signer copy is identical to the original source. Sending is blocked.",422,"PAYMENT_SHEET_COPY_EQUALS_ORIGINAL");
  return {bytes:new Uint8Array(result.bytes),copyHash,originalHash,renderEvidence:result.evidence||null};
}

export function assertSignerCannotAccessOriginal({requestedAsset,signerId,record}) {
  if(requestedAsset==="original"||requestedAsset==="source"||requestedAsset==="requester-full") throw fail("The original payment sheet is never available to a signer.",403,"PAYMENT_SHEET_ORIGINAL_FORBIDDEN");
  const signer=record?.signers?.find(row=>row.signerId===String(signerId));
  if(!signer) throw fail("Signer copy not found.",404,"PAYMENT_SHEET_SIGNER_COPY_NOT_FOUND");
  return signer;
}

export function createFinancePaymentPdf({record,rows}) {
  const eligible=rows.filter(row=>row.status==="SIGNED"&&row.confirmed===true&&row.flagged!==true&&
    (row.paymentMethod!=="mobile_money"||row.mobileNumberVerified===true));
  return (async()=>{
    const pdf=await PDFDocument.create();
    const page=pdf.addPage([595.28,841.89]);
    const font=await pdf.embedFont(StandardFonts.Helvetica);
    const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
    let y=790;
    const line=(text,strong=false)=>{page.drawText(String(text||"").slice(0,100),{x:42,y,size:strong?11:9,font:strong?bold:font,color:rgb(.12,.16,.14)});y-=20;};
    line("IRPA CONFIDENTIAL FINANCE PAYMENT SCHEDULE",true);
    line("Reference: "+record.id);
    line("Document: "+record.title);
    line("Eligible signed rows: "+eligible.length,true);
    for(const row of eligible){
      if(y<90){const next=pdf.addPage([595.28,841.89]);y=790;page=next;}
      line("Signer: "+row.signerName);
      line("Amount: "+row.amount+" "+row.currency);
      line("Method: "+row.paymentMethod);
      line("Particulars: [DECRYPTED BY AUTHORISED FINANCE SERVICE]");
      line("Mobile verified: "+(row.paymentMethod==="mobile_money"?"YES":"N/A"));
      line("Status: "+(row.status==="PAID"?"PAID":"READY FOR PAYMENT"));
      y-=6;
    }
    return pdf.save();
  })();
}
