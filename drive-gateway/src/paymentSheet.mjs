import { PDFDocument, PDFName, StandardFonts, rgb } from "pdf-lib";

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


export async function validateImageOnlyPaymentCopy(bytes,{expectedPages=null,allowedRegions=[]}={}) {
  const input=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes||[]);
  if(input.length<100||input.length>15*1024*1024||new TextDecoder().decode(input.subarray(0,5))!=="%PDF-")throw fail("Signer copy is not a valid PDF.",422,"PAYMENT_SHEET_COPY_NOT_PDF");
  let pdf;
  try{pdf=await PDFDocument.load(input,{updateMetadata:false});}catch{throw fail("Signer copy PDF could not be parsed.",422,"PAYMENT_SHEET_COPY_INVALID");}
  const pageCount=pdf.getPageCount();
  if(pageCount<1||pageCount>100||(expectedPages!==null&&pageCount!==Number(expectedPages)))throw fail("Signer copy page count does not match the source.",422,"PAYMENT_SHEET_COPY_PAGE_COUNT");
  if([pdf.getTitle(),pdf.getAuthor(),pdf.getSubject(),pdf.getCreator(),pdf.getProducer()].some(value=>String(value||"").trim())||String(pdf.getKeywords()||"").trim().length)throw fail("Signer copy contains document metadata.",422,"PAYMENT_SHEET_COPY_METADATA_PRESENT");
  if(pdf.catalog.get(PDFName.of("Names"))||pdf.catalog.get(PDFName.of("Metadata"))||pdf.catalog.get(PDFName.of("AcroForm")))throw fail("Signer copy contains attachments, metadata streams or interactive form content.",422,"PAYMENT_SHEET_COPY_ACTIVE_CONTENT");
  let totalRasterPixels=0;
  for(const page of pdf.getPages()){
    const resources=page.node.Resources();
    const xObjects=resources?.get(PDFName.of("XObject"));
    const xObjectDict=xObjects?pdf.context.lookup(xObjects):null;
    const imageEntries=xObjectDict&&typeof xObjectDict.entries==="function"?xObjectDict.entries():null;
    if(!Array.isArray(imageEntries)||imageEntries.length!==1)throw fail("Every signer-copy page must contain exactly one flattened image.",422,"PAYMENT_SHEET_COPY_NOT_IMAGE_ONLY");
    for(const [,reference] of imageEntries){
      const image=pdf.context.lookup(reference);
      const subtype=image?.dict?.get(PDFName.of("Subtype"));
      if(String(subtype||"")!=="/Image")throw fail("Signer copy contains a non-image page resource.",422,"PAYMENT_SHEET_COPY_NOT_IMAGE_ONLY");
    }
    const fontResources=resources.get(PDFName.of("Font"));
    if(fontResources){
      const fontDict=pdf.context.lookup(fontResources);
      if(!fontDict||typeof fontDict.entries!=="function"||fontDict.entries().length)throw fail("Signer copy contains a font or text layer.",422,"PAYMENT_SHEET_COPY_TEXT_LAYER");
    }
    if(!page.node.Contents())throw fail("Signer copy page has no image content stream.",422,"PAYMENT_SHEET_COPY_NOT_IMAGE_ONLY");
  }
  const {extractText,extractImages,getDocumentProxy,getResolvedPDFJS}=await import("unpdf");
  let rasterDocument;
  try{
    rasterDocument=await getDocumentProxy(input,{maxImageSize:12000000,isOffscreenCanvasSupported:false,isImageDecoderSupported:false});
    const {OPS}=await getResolvedPDFJS();
    if(!OPS)throw fail("PDF operator validation is unavailable.",422,"PAYMENT_SHEET_COPY_RASTER_INVALID");
    const allowedOperatorNames=["dependency","save","restore","transform","setGState","beginGroup","endGroup","beginMarkedContent","beginMarkedContentProps","endMarkedContent","paintImageXObject","paintInlineImageXObject","paintImageMaskXObject"];
    const allowedOperators=new Set(allowedOperatorNames.map(name=>OPS[name]).filter(Number.isInteger));
    const imageOperators=new Set(["paintImageXObject","paintInlineImageXObject","paintImageMaskXObject"].map(name=>OPS[name]).filter(Number.isInteger));
    const extracted=await extractText(rasterDocument);
    const text=Array.isArray(extracted?.text)?extracted.text.join("\n"):String(extracted?.text||"");
    if(text.replace(/[\s\f]+/g,"").length)throw fail("Signer copy contains extractable text.",422,"PAYMENT_SHEET_COPY_TEXT_LAYER");
    for(let pageNumber=1;pageNumber<=pageCount;pageNumber++){
      const pageProxy=await rasterDocument.getPage(pageNumber);
      const operatorList=await pageProxy.getOperatorList();
      const operatorCodes=operatorList?.fnArray;
      const imagePaintCount=Array.isArray(operatorCodes)?operatorCodes.filter(code=>imageOperators.has(code)).length:0;
      if(!Array.isArray(operatorCodes)||imagePaintCount!==1||operatorCodes.some(code=>!allowedOperators.has(code)))throw fail("Signer copy contains drawing or text operators beyond a single image placement.",422,"PAYMENT_SHEET_COPY_NOT_IMAGE_ONLY");
      let images;
      try{images=await extractImages(rasterDocument,pageNumber,{format:"rgba"});}catch{throw fail("Signer-copy raster could not be independently decoded for privacy validation.",422,"PAYMENT_SHEET_COPY_RASTER_INVALID");}
      if(!Array.isArray(images)||images.length!==1)throw fail("Every signer-copy page must decode to exactly one flattened raster image.",422,"PAYMENT_SHEET_COPY_NOT_IMAGE_ONLY");
      const image=images[0],width=Number(image?.width),height=Number(image?.height),rawData=image?.data,bounds=image?.bounds;
      const data=rawData instanceof ArrayBuffer?new Uint8Array(rawData):ArrayBuffer.isView(rawData)?new Uint8Array(rawData.buffer,rawData.byteOffset,rawData.byteLength):null;
      const pixels=width*height;
      totalRasterPixels+=pixels;
      if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1)throw fail("Signer-copy raster has invalid decoded pixel dimensions.",422,"PAYMENT_SHEET_COPY_RASTER_INVALID");
      if(pixels>12000000||totalRasterPixels>30000000)throw fail("Signer-copy raster exceeds the privacy-validation pixel limit.",422,"PAYMENT_SHEET_COPY_RASTER_INVALID");
      if(!data||data.length!==pixels*4)throw fail("Signer-copy raster decoder did not return complete RGBA pixel data.",422,"PAYMENT_SHEET_COPY_RASTER_INVALID");
      const page=pdf.getPages()[pageNumber-1],pageWidth=page.getWidth(),pageHeight=page.getHeight();
      if(!bounds||Math.abs(Number(bounds.x))>0.5||Math.abs(Number(bounds.y))>0.5||Math.abs(Number(bounds.width)-pageWidth)>0.5||Math.abs(Number(bounds.height)-pageHeight)>0.5)throw fail("The signer-copy raster must cover the complete page without clipping or overlays.",422,"PAYMENT_SHEET_COPY_RASTER_BOUNDS");
      const permittedPixels=new Uint8Array(pixels);
      for(const region of (Array.isArray(allowedRegions)?allowedRegions:[])){
        if(Number(region?.page)!==pageNumber)continue;
        const left=Math.max(0,Math.floor(Number(region.x)*width/100));
        const top=Math.max(0,Math.floor(Number(region.y)*height/100));
        const right=Math.min(width,Math.ceil((Number(region.x)+Number(region.width))*width/100));
        const bottom=Math.min(height,Math.ceil((Number(region.y)+Number(region.height))*height/100));
        for(let y=top;y<bottom;y++)permittedPixels.fill(1,y*width+left,y*width+right);
      }
      for(let pixel=0;pixel<pixels;pixel++){
        if(permittedPixels[pixel])continue;
        const offset=pixel*4;
        if(data[offset]!==0||data[offset+1]!==0||data[offset+2]!==0||data[offset+3]!==255)throw fail("Signer copy contains unmasked pixels outside the explicitly permitted regions.",422,"PAYMENT_SHEET_COPY_UNMASKED_PIXELS");
      }
    }
  }catch(error){
    if(error?.code)throw error;
    throw fail("Signer-copy raster could not be independently decoded for privacy validation.",422,"PAYMENT_SHEET_COPY_RASTER_INVALID");
  }finally{
    try{await rasterDocument?.loadingTask?.destroy?.();}catch{}
  }
  return {pageCount,copyHash:await sha256Hex(input)};
}

function validatePreparedPaymentInput(input) {
  if(input?.documentType!=="PAYMENT_SHEET")throw fail("Payment-sheet workflow must be explicitly selected.");
  if(!clean(input.title)||!clean(input.period))throw fail("Payment sheet title and period are required.");
  const required=["title","period","currency","headings","declaration"];
  const categories=new Set((input.sharedRegions||[]).map(region=>region?.category));
  for(const category of required)if(!categories.has(category))throw fail("Mark the shared "+category+" region before preparing signer copies.",422,"PAYMENT_SHEET_MASKING_REQUIRED");
  if(!Array.isArray(input.sharedRegions)||input.sharedRegions.some(region=>!validRect(region)))throw fail("Shared payment-sheet regions are invalid.",422,"PAYMENT_SHEET_MASKING_REQUIRED");
  if(!Array.isArray(input.signers)||!input.signers.length)throw fail("At least one signer is required.");
  const signerIds=new Set(),emails=new Set();
  for(const signer of input.signers){
    const id=clean(signer.signerId),email=clean(signer.email).toLowerCase();
    if(!id||signerIds.has(id)||!/^\S+@\S+\.\S+$/.test(email)||emails.has(email))throw fail("Each payment signer requires a unique ID and email address.");
    signerIds.add(id);emails.add(email);
    if(!validRect(signer.rowRegion)||!validRect(signer.signatureField))throw fail("Every signer requires a marked row and signature field.",422,"PAYMENT_SHEET_MASKING_REQUIRED");
  }
  return {title:clean(input.title),period:clean(input.period),sharedRegions:input.sharedRegions,signers:input.signers};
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
    let page=pdf.addPage([595.28,841.89]);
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
      line("Particulars: "+JSON.stringify(row.particulars||{}));
      line("Mobile verified: "+(row.paymentMethod==="mobile_money"?"YES":"N/A"));
      line("Status: "+(row.status==="PAID"?"PAID":"READY FOR PAYMENT"));
      y-=6;
    }
    return pdf.save();
  })();
}


export function createPaymentSheetService({meta,storage,env,renderMaskedPdf,notifyRequester,sendInvitation,now=()=>new Date()}={}) {
  if(!meta||!storage) throw new Error("Payment Sheet metadata and private storage adapters are required.");
  const secret=()=>env?.IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY||"";
  const getRecord=async id=>{const value=await meta.get("paymentSheets",id);if(!value)throw fail("Payment sheet not found.",404,"PAYMENT_SHEET_NOT_FOUND");return value;};
  const saveRecord=async record=>{await meta.update("paymentSheets",record.id,record);return record;};
  const privatePut=async(path,bytes,contentType="application/pdf")=>{
    if(typeof storage.put!=="function")throw fail("Private payment-sheet storage is unavailable.",503,"PAYMENT_SHEET_STORAGE_UNAVAILABLE");
    const result=await storage.put({path,bytes:new Uint8Array(bytes),contentType,metadata:{classification:"Restricted",noPublicAccess:true}});
    if(!result?.id)throw fail("Private payment-sheet storage did not return an object ID.",503,"PAYMENT_SHEET_STORAGE_UNAVAILABLE");
    return String(result.id);
  };
  const privateGet=async id=>{
    const bytes=await storage.get(String(id));
    if(!bytes)throw fail("Private payment-sheet asset is unavailable.",404,"PAYMENT_SHEET_ASSET_NOT_FOUND");
    return new Uint8Array(bytes);
  };
  return Object.freeze({
    async create({input,sourceBytes,requester,documentOwnerUid}) {
      if(!requester?.uid||String(requester.uid)!==String(input?.requesterUid))throw fail("Requester identity mismatch.",403);
      if(String(documentOwnerUid||"")!==String(requester.uid))throw fail("Only the document owner may prepare this payment sheet.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      const config=validatePaymentSheetConfiguration(input);
      const original=new Uint8Array(sourceBytes||[]);
      if(!original.length)throw fail("The source payment PDF is unavailable.",422);
      const originalHash=await sha256Hex(original);
      const id="PAY-"+crypto.randomUUID();
      const originalStorageId=await privatePut("payment-sheets/"+id+"/requester-original.pdf",original);
      const signerCopies=[];
      try {
        for(const signer of config.signers) {
          const copy=await createIrreversibleSignerCopy({sourceBytes:original,originalHash,signer,sharedRegions:config.sharedRegions,renderMaskedPdf});
          const storageId=await privatePut("payment-sheets/"+id+"/signers/"+signer.signerId+"/masked.pdf",copy.bytes);
          signerCopies.push({signerId:signer.signerId,storageId,copyHash:copy.copyHash,originalHash:copy.originalHash});
        }
      } catch(error) {
        for(const copy of signerCopies) await storage.delete?.(copy.storageId).catch?.(()=>{});
        await storage.delete?.(originalStorageId).catch?.(()=>{});
        throw error;
      }
      const record={
        id,documentType:"PAYMENT_SHEET",title:config.title,period:config.period,
        requesterUid:requester.uid,documentOwnerUid:String(documentOwnerUid),
        executiveDirectorUid:String(input.executiveDirectorUid||""),
        directorInternalOversightUid:String(input.directorInternalOversightUid||""),
        authorisedFinanceUids:Array.isArray(input.authorisedFinanceUids)?input.authorisedFinanceUids.map(String):[],
        originalHash,originalStorageId,sharedRegions:config.sharedRegions,
        totalsRevealed:config.totalsRevealed,signingMode:"PARALLEL",
        status:"INVITATIONS_PENDING",createdAt:now().toISOString(),
        signers:config.signers.map(row=>({...row,signerName:String(input.signers.find(x=>x.signerId===row.signerId)?.signerName||"").slice(0,120),uid:String(input.signers.find(x=>x.signerId===row.signerId)?.uid||""),particularsCiphertext:null,particulars:null})),
        signerCopies, audit:[{event:"PAYMENT_SHEET_CREATED",actorUid:requester.uid,at:now().toISOString(),originalHash}]
      };
      await meta.create("paymentSheets",id,record);
      if(typeof sendInvitation!=="function")throw fail("Payment-sheet invitation delivery is unavailable; no original PDF will be sent.",503,"PAYMENT_SHEET_INVITATION_UNAVAILABLE");
      const results=await Promise.all(record.signers.map(async row=>{
        const copy=signerCopies.find(item=>item.signerId===row.signerId);
        return sendInvitation({paymentSheetId:id,signerId:row.signerId,signerUid:row.uid,signerEmail:String(input.signers.find(x=>x.signerId===row.signerId)?.email||""),signerName:row.signerName,copyHash:copy.copyHash,copyStorageId:copy.storageId});
      }));
      record.signers=record.signers.map((row,index)=>({...row,invitationStatus:results[index]?.accepted===true?"SENT":"FAILED"}));
      record.status=record.signers.every(row=>row.invitationStatus==="SENT")?"INVITATIONS_SENT":"INVITATION_FAILURE";
      record.audit.push({event:"PAYMENT_SHEET_INVITATIONS_DISPATCHED",actorUid:requester.uid,at:now().toISOString(),count:record.signers.length});
      await saveRecord(record);
      return {id,status:record.status,signers:record.signers.map(row=>({signerId:row.signerId,status:row.status,invitationStatus:row.invitationStatus}))};
    },
    async prepareFromRequesterCopies({input,sourceBytes,requester,preparedCopies}) {
      if(!requester?.uid||String(requester.uid)!==String(input?.requesterUid))throw fail("Requester identity mismatch.",403);
      if(String(input?.documentOwnerUid||"")!==String(requester.uid))throw fail("Only the authenticated document owner may prepare this payment sheet.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      const config=validatePreparedPaymentInput(input);
      const original=new Uint8Array(sourceBytes||[]);
      if(!original.length)throw fail("The original source PDF is unavailable.",422);
      if(original.length>10*1024*1024)throw fail("The original source PDF exceeds the 10 MB limit.",413,"PAYMENT_SHEET_SOURCE_TOO_LARGE");
      let sourcePdf;
      try{sourcePdf=await PDFDocument.load(original,{updateMetadata:false});}catch{throw fail("The original source is not a valid PDF.",422,"PAYMENT_SHEET_SOURCE_INVALID");}
      const originalHash=await sha256Hex(original),pageCount=sourcePdf.getPageCount();
      if(!Array.isArray(preparedCopies)||preparedCopies.length!==config.signers.length)throw fail("A separate masked copy is required for every signer.",422,"PAYMENT_SHEET_SIGNER_COPY_MISSING");
      const bySigner=new Map(preparedCopies.map(copy=>[String(copy.signerId),copy]));
      if(bySigner.size!==config.signers.length)throw fail("Duplicate signer copy identities are not allowed.",422,"PAYMENT_SHEET_SIGNER_COPY_DUPLICATE");
      const validated=[];
      for(const signer of config.signers){
        const supplied=bySigner.get(String(signer.signerId));
        if(!supplied?.bytes)throw fail("A masked copy is missing for signer "+signer.signerId+".",422,"PAYMENT_SHEET_SIGNER_COPY_MISSING");
        const allowedRegions=[...config.sharedRegions,signer.rowRegion,signer.signatureField];
        const checked=await validateImageOnlyPaymentCopy(supplied.bytes,{expectedPages:pageCount,allowedRegions});
        if(clean(supplied.copyHash).toLowerCase()!==checked.copyHash)throw fail("The browser copy hash does not match the Gateway-calculated hash.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
        if(checked.copyHash===originalHash)throw fail("Signer copy is identical to the original source.",422,"PAYMENT_SHEET_COPY_EQUALS_ORIGINAL");
        validated.push({signer,bytes:new Uint8Array(supplied.bytes),copyHash:checked.copyHash,pageCount:checked.pageCount});
      }
      const id="PAY-"+crypto.randomUUID(),stored=[];
      try{
        const originalStorageId=await privatePut("payment-sheets/"+id+"/requester-original.pdf",original);
        stored.push(originalStorageId);
        const signerCopies=[];
        for(const copy of validated){
          const storageId=await privatePut("payment-sheets/"+id+"/signers/"+copy.signer.signerId+"/masked.pdf",copy.bytes);
          stored.push(storageId);
          signerCopies.push({signerId:copy.signer.signerId,storageId,copyHash:copy.copyHash,originalHash,pageCount:copy.pageCount});
        }
        const record={
          id,documentType:"PAYMENT_SHEET",title:config.title,period:config.period,
          requesterUid:String(requester.uid),documentOwnerUid:String(input.documentOwnerUid),
          originalHash,originalStorageId,sharedRegions:config.sharedRegions,
          totalsRevealed:false,signingMode:"PARALLEL",status:"PREPARED",
          createdAt:now().toISOString(),
          signers:config.signers.map(signer=>({
            signerId:String(signer.signerId),signerName:String(signer.signerName||"").slice(0,120),
            email:String(signer.email).trim().toLowerCase(),uid:null,
            rowRegion:signer.rowRegion,signatureField:signer.signatureField,
            status:"PENDING",invitationStatus:"NOT_SENT",confirmed:false,flagged:false
          })),
          signerCopies,
          audit:[{event:"PAYMENT_SHEET_PREPARED",actorUid:String(requester.uid),at:now().toISOString(),originalHash,copyHashes:signerCopies.map(copy=>({signerId:copy.signerId,copyHash:copy.copyHash}))}]
        };
        await meta.create("paymentSheets",id,record);
        return {id,status:"PREPARED",originalHash,signers:signerCopies.map(copy=>({signerId:copy.signerId,copyHash:copy.copyHash,pageCount:copy.pageCount}))};
      }catch(error){
        for(const storageId of stored)await storage.delete?.(storageId).catch?.(()=>{});
        throw error;
      }
    },
    async getSignerCopy({id,signerId,user}) {
      const record=await getRecord(id);
      const row=record.signers.find(item=>item.signerId===String(signerId));
      if(!row||row.invitationStatus!=="SENT")throw fail("This signer copy is not available to this account.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      if(row.uid&&String(row.uid)!==String(user?.uid||""))throw fail("This signer copy is not available to this account.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      if(!row.uid){if(user?.emailVerified!==true||clean(user?.email).toLowerCase()!==String(row.email||"").toLowerCase())throw fail("This signer copy is not available to this account.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");row.uid=String(user.uid);record.audit.push({event:"PAYMENT_SHEET_SIGNER_IDENTITY_BOUND",actorUid:String(user.uid),signerId:row.signerId,at:now().toISOString()});await saveRecord(record);}
      const asset=record.signerCopies.find(item=>item.signerId===row.signerId);
      if(!asset||asset.originalHash!==record.originalHash)throw fail("Signer-copy source hash binding failed.",409,"PAYMENT_SHEET_HASH_BINDING_FAILED");
      const bytes=await privateGet(asset.storageId);
      if(await sha256Hex(bytes)!==asset.copyHash)throw fail("Signer-copy integrity check failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
      return {bytes,hash:asset.copyHash,originalHash:asset.originalHash};
    },
    async saveParticulars({id,signerId,particulars,actor,afterSignature=false}) {
      const record=await getRecord(id),index=record.signers.findIndex(row=>row.signerId===String(signerId));
      if(index<0)throw fail("Signer row not found.",404);
      const row=record.signers[index];
      const isSigner=String(actor?.uid||"")===String(row.uid||"");
      if(isSigner&&row.particularsMode!=="signer")throw fail("The payer assigned entry of payment particulars.",403,"PAYMENT_PARTICULARS_ENTRY_FORBIDDEN");
      if(!isSigner&&String(actor?.uid||"")!==record.requesterUid)throw fail("Only the payer or assigned signer may enter payment particulars.",403);
      const updated=updatePaymentParticulars({...row,particulars:row._transientParticulars||null},{particulars,actorUid:actor.uid,now:now(),afterSignature:afterSignature||row.status==="SIGNED"});
      const encrypted=await encryptPaymentParticulars(particulars,{secret:secret(),envelopeId:id,signerId:row.signerId,version:updated.particularsVersion});
      const {particulars:discard,_transientParticulars,...safeRow}=updated;
      record.signers[index]={...safeRow,particularsCiphertext:encrypted};
      record.audit.push({event:"PAYMENT_PARTICULARS_ENCRYPTED",actorUid:actor.uid,signerId:row.signerId,at:now().toISOString(),version:updated.particularsVersion});
      await saveRecord(record);
      return {ok:true,status:record.signers[index].status,particularsVersion:updated.particularsVersion};
    },
    async verifyMobile({id,signerId,actor,numberMatched,registeredNameMatched}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==record.requesterUid)throw fail("Only the payer may verify mobile details.",403);
      const index=record.signers.findIndex(row=>row.signerId===String(signerId));
      if(index<0)throw fail("Signer row not found.",404);
      const row=verifyMobileNumber(record.signers[index],{actorUid:actor.uid,numberMatched,registeredNameMatched,now:now()});
      record.signers[index]=row;
      record.audit.push({event:"MOBILE_NUMBER_MANUALLY_VERIFIED",actorUid:actor.uid,signerId:row.signerId,at:row.mobileVerifiedAt});
      await saveRecord(record);
      return {ok:true,mobileNumberVerified:true,mobileVerifiedByUid:row.mobileVerifiedByUid,mobileVerifiedAt:row.mobileVerifiedAt};
    },
    async markPaid({id,signerId,actor,idempotencyKey}) {
      const record=await getRecord(id);
      if(!record.authorisedFinanceUids.includes(String(actor?.uid||""))&&String(actor?.uid||"")!==record.requesterUid)throw fail("Only the payer or an authorised Finance officer may mark payment.",403);
      const index=record.signers.findIndex(row=>row.signerId===String(signerId));
      if(index<0)throw fail("Signer row not found.",404);
      record.signers[index]=markPaymentRowPaid(record.signers[index],{actorUid:actor.uid,idempotencyKey,now:now()});
      record.audit.push({event:"PAYMENT_MARKED_PAID",actorUid:actor.uid,signerId:String(signerId),at:record.signers[index].paidAt});
      await saveRecord(record);
      return {ok:true,status:"PAID",paidAt:record.signers[index].paidAt};
    },
    async financePdf({id,actor}) {
      const record=await getRecord(id);
      if(!record.authorisedFinanceUids.includes(String(actor?.uid||"")))throw fail("Finance payment PDF access is restricted to authorised Finance officers.",403);
      const rows=[];
      for(const row of record.signers) {
        if(row.status!=="SIGNED"||row.confirmed!==true||row.flagged===true||(row.paymentMethod==="mobile_money"&&row.mobileNumberVerified!==true))continue;
        const particulars=row.particularsCiphertext?await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}):{};
        rows.push({...row,particulars});
      }
      return createFinancePaymentPdf({record,rows});
    }
  });
}

export async function routePaymentSheetRequest(req,ctx) {
  const {pathname}=new URL(req.url);
  const match=pathname.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/signer-copy\/([A-Za-z0-9_-]{1,100})\.pdf$/);
  if(req.method==="GET"&&match) {
    const user=await ctx.verifyUser(req);
    if(!ctx.paymentSheetService)throw fail("Payment Sheet service is unavailable.",503);
    const result=await ctx.paymentSheetService.getSignerCopy({id:match[1],signerId:match[2],user});
    return new Response(result.bytes,{status:200,headers:{"content-type":"application/pdf","content-disposition":"inline; filename=\"payment-sheet-signer-copy.pdf\"","cache-control":"no-store, private","pragma":"no-cache","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox","x-document-sha256":result.hash,"x-original-document-sha256":result.originalHash}});
  }
  return null;
}
