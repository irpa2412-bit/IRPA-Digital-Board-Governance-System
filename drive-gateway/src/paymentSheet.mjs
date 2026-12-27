import { PDFDocument, PDFName, StandardFonts, rgb } from "pdf-lib";
import { issueEmailSigningLink, inspectEmailSigningLink, createFreshSigningSession, markEmailSignerSigned } from "./emailSigning/index.mjs";
import { validateSignatureInput } from "./pdf.mjs";
import { randomHex } from "./util.mjs";

const METHODS = new Set(["mobile_money", "bank_account"]);
const CURRENCIES = /^[A-Z]{3}$/;
const HEX = /^[a-f0-9]{64}$/i;
const clean = value => String(value ?? "").trim();
const fail = (message, status=400, code="PAYMENT_SHEET_INVALID") => Object.assign(new Error(message), {status,code});
const iso = value => new Date(value).toISOString();

// Admit the full Finance function, including its registered personnel and finance-specific posts.
// Eligibility is still verified against the authenticated person's active register appointment.
export const PAYMENT_SHEET_PALETTE_FINANCE_ROLES = Object.freeze([
  "Finance Personnel",
  "Finance Person",
  "Finance",
  "Finance Department",
  "Finance Team",
  "Finance Manager",
  "Finance Officer",
  "Finance Assistant",
  "Finance Administrator",
  "Finance Clerk",
  "Finance Attendant",
  "Accountant",
  "Accounts Officer",
  "Accounts Assistant",
  "Treasurer",
  "Director Finance & Administration",
  "Director of Finance and Administration",
  "Director Finance and Administration"
]);
export const PAYMENT_SHEET_PALETTE_AUTHORITY_ROLES = Object.freeze([
  "Executive Director",
  "Directorate of Internal Oversight",
  "Internal Oversight",
  "Internal Oversight Personnel",
  "Internal Oversight Officer",
  "Internal Oversight Staff",
  "Director of Internal Oversight",
  // Retain the legacy Employee Register label for the same DIO office.
  "Director Internal Oversight",
  ...PAYMENT_SHEET_PALETTE_FINANCE_ROLES
]);

// The verifier must resolve an active Member/Employee register appointment for the authenticated UID.
export async function resolvePaymentSheetPaletteAuthority({user,verifyAuthority,verifyOffice}={}) {
  if(!String(user?.uid||"").trim()||!String(user?.token||"").trim())return null;
  const verifyRole=async role=>{
    if(typeof verifyAuthority!=="function")return false;
    try{
      const result=await verifyAuthority(user,role);
      return result?.verified===true&&clean(result.authorityRole).toLowerCase()===role.toLowerCase();
    }catch(error){
      if([401,403].includes(Number(error?.status)))return false;
      throw error;
    }
  };
  // The ED remains a named office; Finance and the Directorate are resolved by
  // authenticated active register office/department assignments, not finite job-title lists.
  if(await verifyRole("Executive Director"))return "Executive Director";
  if(typeof verifyOffice==="function"){
    for(const office of ["Finance","Finance Department","Finance Office","Finance Unit","Finance & Administration","Finance and Administration","Finance Administration"]){
      if(await verifyOffice(user,office)===true)return office;
    }
    for(const office of ["Directorate of Internal Oversight","Internal Oversight"]){
      if(await verifyOffice(user,office)===true)return office;
    }
  }
  // Retain exact legacy register-role support for older records while the department
  // assignment fields remain the authoritative path for the complete functions.
  for(const role of PAYMENT_SHEET_PALETTE_AUTHORITY_ROLES){
    if(role==="Executive Director")continue;
    if(await verifyRole(role))return role;
  }
  return null;
}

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


const PNG_SIGNATURE=Uint8Array.from([137,80,78,71,13,10,26,10]);
const PNG_CRC_TABLE=(()=>{const table=new Uint32Array(256);for(let n=0;n<256;n++){let value=n;for(let k=0;k<8;k++)value=(value&1)?(0xedb88320^(value>>>1)):(value>>>1);table[n]=value>>>0;}return table;})();
function pngCrc32(type,data){let crc=0xffffffff;for(const value of type)crc=PNG_CRC_TABLE[(crc^value)&255]^(crc>>>8);for(const value of data)crc=PNG_CRC_TABLE[(crc^value)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
function paethPredictor(a,b,c){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
function rectangleUnionArea(rects){
 const edges=[...new Set(rects.flatMap(rect=>[rect.left,rect.right]))].sort((a,b)=>a-b);
 let area=0;
 for(let index=0;index<edges.length-1;index++){
  const left=edges[index],right=edges[index+1];
  if(right<=left)continue;
  const intervals=rects.filter(rect=>rect.left<right&&rect.right>left)
   .map(rect=>[rect.top,rect.bottom]).filter(([top,bottom])=>bottom>top).sort((a,b)=>a[0]-b[0]);
  let covered=0,start=null,end=null;
  for(const [top,bottom] of intervals){
   if(start===null){start=top;end=bottom;}
   else if(top<=end)end=Math.max(end,bottom);
   else{covered+=end-start;start=top;end=bottom;}
  }
  if(start!==null)covered+=end-start;
  area+=(right-left)*covered;
 }
 return area;
}
export async function decodeAndValidateMaskedPaymentPng(bytes,{expectedWidth,expectedHeight,pageNumber,allowedRegions=[],maxBytes=8*1024*1024,maxPixels=2000000}={}){
 const input=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes||[]);
 if(input.length<57||input.length>maxBytes||!PNG_SIGNATURE.every((v,i)=>input[i]===v))throw fail("Signer page must be a PNG image within the upload limit.",422,"PAYMENT_SHEET_PAGE_NOT_PNG");
 const view=new DataView(input.buffer,input.byteOffset,input.byteLength);
 let offset=8,width=0,height=0,bitDepth=0,colorType=0,interlace=0,seenHeader=false,seenData=false,ended=false;
 const compressed=[];
 while(offset+12<=input.length){
  const length=view.getUint32(offset,false);offset+=4;
  if(length>maxBytes||offset+4+length+4>input.length)throw fail("PNG chunk length is invalid or exceeds the upload limit.",422,"PAYMENT_SHEET_PNG_INVALID");
  const type=input.subarray(offset,offset+4);offset+=4;
  const data=input.subarray(offset,offset+length);offset+=length;
  const expectedCrc=view.getUint32(offset,false);offset+=4;
  if(pngCrc32(type,data)!==expectedCrc)throw fail("PNG chunk checksum validation failed.",422,"PAYMENT_SHEET_PNG_CRC");
  const name=String.fromCharCode(...type);
  if(!seenHeader&&name!=="IHDR")throw fail("PNG header must be the first chunk.",422,"PAYMENT_SHEET_PNG_INVALID");
  if(name==="IHDR"){
   if(seenHeader||length!==13)throw fail("PNG header is duplicated or malformed.",422,"PAYMENT_SHEET_PNG_INVALID");
   const header=new DataView(data.buffer,data.byteOffset,data.byteLength);
   width=header.getUint32(0,false);height=header.getUint32(4,false);bitDepth=data[8];colorType=data[9];interlace=data[12];
   if(!width||!height||bitDepth!==8||colorType!==6||data[10]!==0||data[11]!==0||interlace!==0)throw fail("PNG must be a non-interlaced 8-bit RGBA image.",422,"PAYMENT_SHEET_PNG_FORMAT");
   if(width*height>maxPixels)throw fail("PNG page exceeds the decoded-pixel limit.",413,"PAYMENT_SHEET_PNG_TOO_LARGE");
   if(width!==Number(expectedWidth)||height!==Number(expectedHeight))throw fail("PNG page dimensions do not match the original PDF page.",422,"PAYMENT_SHEET_PAGE_DIMENSIONS");
   seenHeader=true;
  }else if(name==="IDAT"){
   if(ended||!seenHeader)throw fail("PNG image data is not contiguous or is out of order.",422,"PAYMENT_SHEET_PNG_INVALID");
   seenData=true;compressed.push(data);
  }else if(name==="IEND"){
   if(length!==0||!seenData)throw fail("PNG end marker is invalid.",422,"PAYMENT_SHEET_PNG_INVALID");
   ended=true;break;
  }else{
   if(seenData)throw fail("PNG contains unsupported chunks after image data.",422,"PAYMENT_SHEET_PNG_INVALID");
   if((type[0]&32)===0)throw fail("PNG contains an unsupported critical chunk.",422,"PAYMENT_SHEET_PNG_INVALID");
   if(name==="acTL"||name==="fcTL"||name==="fdAT")throw fail("Animated PNG pages are not accepted.",422,"PAYMENT_SHEET_PNG_ANIMATED");
  }
 }
 if(!seenHeader||!seenData||!ended||offset!==input.length)throw fail("PNG is incomplete or contains trailing data.",422,"PAYMENT_SHEET_PNG_INVALID");
 const compressedLength=compressed.reduce((sum,part)=>sum+part.length,0);
 if(!compressedLength||compressedLength>maxBytes)throw fail("PNG compressed data exceeds the upload limit.",413,"PAYMENT_SHEET_PNG_TOO_LARGE");
 const zlibBytes=new Uint8Array(compressedLength);let cursor=0;for(const part of compressed){zlibBytes.set(part,cursor);cursor+=part.length;}
 let decoded;
 try{const stream=new Blob([zlibBytes]).stream().pipeThrough(new DecompressionStream("deflate"));decoded=new Uint8Array(await new Response(stream).arrayBuffer());}
 catch{throw fail("PNG image data could not be decompressed.",422,"PAYMENT_SHEET_PNG_DECODE");}
 const stride=width*4,expectedLength=(stride+1)*height;
 if(decoded.length!==expectedLength)throw fail("PNG decoded data length does not match its dimensions.",422,"PAYMENT_SHEET_PNG_DECODE");
 const rgba=new Uint8Array(stride*height);
 for(let y=0;y<height;y++){
  const filter=decoded[y*(stride+1)],sourceStart=y*(stride+1)+1,targetStart=y*stride;
  if(filter>4)throw fail("PNG uses an unsupported row filter.",422,"PAYMENT_SHEET_PNG_FILTER");
  for(let i=0;i<stride;i++){
   const raw=decoded[sourceStart+i],left=i>=4?rgba[targetStart+i-4]:0,above=y?rgba[targetStart-stride+i]:0,upperLeft=y&&i>=4?rgba[targetStart-stride+i-4]:0;
   const predictor=filter===0?0:filter===1?left:filter===2?above:filter===3?Math.floor((left+above)/2):paethPredictor(left,above,upperLeft);
   rgba[targetStart+i]=(raw+predictor)&255;
  }
 }
 const permittedByPage=(Array.isArray(allowedRegions)?allowedRegions:[]).filter(region=>Number(region?.page)===Number(pageNumber));
 const rects=permittedByPage.map(region=>({left:Math.max(0,Math.floor(Number(region.x)*width/100)),right:Math.min(width,Math.ceil((Number(region.x)+Number(region.width))*width/100)),top:Math.max(0,Math.floor(Number(region.y)*height/100)),bottom:Math.min(height,Math.ceil((Number(region.y)+Number(region.height))*height/100))}));
 const permittedPixelArea=rectangleUnionArea(rects),visibleFraction=permittedPixelArea/(width*height);
 if(visibleFraction>0.70+1e-9)throw fail("Marked signer regions expose more than 70% of this page. The copy is rejected to prevent broad or missing redaction.",422,"PAYMENT_SHEET_MASK_COVERAGE_TOO_HIGH");
 for(let y=0;y<height;y++){
  const intervals=rects.filter(rect=>y>=rect.top&&y<rect.bottom).sort((a,b)=>a.left-b.left);
  let intervalIndex=0,allowedEnd=0;
  for(let x=0;x<width;x++){
   while(intervalIndex<intervals.length&&x>=intervals[intervalIndex].right){intervalIndex++;allowedEnd=0;}
   if(intervalIndex<intervals.length&&x>=intervals[intervalIndex].left){allowedEnd=Math.max(allowedEnd,intervals[intervalIndex].right);if(x<allowedEnd)continue;}
   const at=(y*width+x)*4;
   if(rgba[at]!==0||rgba[at+1]!==0||rgba[at+2]!==0||rgba[at+3]!==255)throw fail("Signer PNG contains non-black pixels outside the explicitly permitted regions.",422,"PAYMENT_SHEET_COPY_UNMASKED_PIXELS");
  }
 }
 return {width,height,rgba,bytes:input};
}
export function expectedPaymentPagePixels(page){
 const crop=page.getCropBox(),angle=((Number(page.getRotation?.().angle)||0)%360+360)%360,rotated=angle===90||angle===270;
 return {width:Math.ceil((rotated?crop.height:crop.width)*2),height:Math.ceil((rotated?crop.width:crop.height)*2),pageWidth:rotated?crop.height:crop.width,pageHeight:rotated?crop.width:crop.height};
}
export async function createPaymentPdfFromPngPages(pages,pageSizes){
 const pdf=await PDFDocument.create({updateMetadata:false});
 for(let index=0;index<pages.length;index++){
  const image=await pdf.embedPng(pages[index].bytes),size=pageSizes[index],page=pdf.addPage([size.pageWidth,size.pageHeight]);
  page.drawImage(image,{x:0,y:0,width:size.pageWidth,height:size.pageHeight});
 }
 pdf.context.trailerInfo.Info=undefined;
 return new Uint8Array(await pdf.save({useObjectStreams:false,addDefaultPage:false,updateMetadata:false}));
}

export function validatePreparedPaymentInput(input) {
  if(input?.documentType!=="PAYMENT_SHEET")throw fail("Payment-sheet workflow must be explicitly selected.");
  if(!clean(input.title)||!clean(input.period))throw fail("Payment sheet title and period are required.");
  const ownerEmail=clean(input.ownerCollectionEmail).toLowerCase();
  if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(ownerEmail)||ownerEmail.length>254)throw fail("A valid document-owner collection email is required.",422,"PAYMENT_SHEET_OWNER_EMAIL_REQUIRED");
  const required=["title","period","currency","headings","declaration"];
  const categories=new Set((input.sharedRegions||[]).map(region=>region?.category));
  for(const category of required)if(!categories.has(category))throw fail("Mark the shared "+category+" region before preparing signer copies.",422,"PAYMENT_SHEET_MASKING_REQUIRED");
  if(!Array.isArray(input.sharedRegions)||input.sharedRegions.some(region=>!validRect(region)))throw fail("Shared payment-sheet regions are invalid.",422,"PAYMENT_SHEET_MASKING_REQUIRED");
  if(!Array.isArray(input.signers)||!input.signers.length||input.signers.length>10)throw fail("Payment sheets require between one and ten signers.");
  const signerIds=new Set(),emails=new Set();
  const signers=input.signers.map((signer,index)=>{
    const signerId=clean(signer.signerId),email=clean(signer.email).toLowerCase();
    if(!signerId||signerIds.has(signerId)||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)||emails.has(email))throw fail("Each signer requires a unique ID and email address.");
    signerIds.add(signerId);emails.add(email);
    if(!validRect(signer.rowRegion)||!validRect(signer.signatureField))throw fail("Every signer requires a marked row and signature field.",422,"PAYMENT_SHEET_MASKING_REQUIRED");
    if(email===ownerEmail)throw fail("The owner collection email must be distinct from every signer email.",422,"PAYMENT_SHEET_OWNER_EMAIL_MUST_BE_DISTINCT");
    const amount=Number(signer.amount),currency=clean(signer.currency).toUpperCase(),paymentMethod=clean(signer.paymentMethod);
    if(!Number.isFinite(amount)||amount<=0||amount>1e12)throw fail("Enter a positive payer-authorised amount for every signer.",422,"PAYMENT_SHEET_AMOUNT_INVALID");
    if(!CURRENCIES.test(currency))throw fail("Use a three-letter ISO currency code.",422,"PAYMENT_SHEET_CURRENCY_INVALID");
    if(!METHODS.has(paymentMethod))throw fail("Payment method must be mobile money or bank account.",422,"PAYMENT_SHEET_PAYMENT_METHOD_INVALID");
    return {signerId,signerName:clean(signer.signerName),email,rowIndex:index,rowRegion:signer.rowRegion,signatureField:signer.signatureField,amount,currency,paymentMethod,particularsMode:"signer"};
  });
  for(const shared of input.sharedRegions){
    for(const signer of signers){
      if(paymentRegionsOverlap(shared,signer.rowRegion)||paymentRegionsOverlap(shared,signer.signatureField))
        throw fail("A shared field overlaps a signer-only payment row or signature area. Separate the markings before preparing copies.",422,"PAYMENT_SHEET_MASK_REGION_OVERLAP");
    }
  }
  for(let index=0;index<signers.length;index++){
    for(let other=index+1;other<signers.length;other++){
      const left=[signers[index].rowRegion,signers[index].signatureField],right=[signers[other].rowRegion,signers[other].signatureField];
      if(left.some(a=>right.some(b=>paymentRegionsOverlap(a,b))))
        throw fail("Two signers' payment rows or signature regions overlap. Each signer's information must be isolated.",422,"PAYMENT_SHEET_MASK_REGION_OVERLAP");
    }
  }
  return {title:clean(input.title),period:clean(input.period),ownerCollectionEmail:ownerEmail,sharedRegions:input.sharedRegions,signers};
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
function paymentRegionsOverlap(a,b){
  return Number(a.page)===Number(b.page)&&Number(a.x)<Number(b.x)+Number(b.width)&&Number(b.x)<Number(a.x)+Number(a.width)&&Number(a.y)<Number(b.y)+Number(b.height)&&Number(b.y)<Number(a.y)+Number(a.height);
}

function paymentRegionUnionArea(regions){
  const edges=[...new Set(regions.flatMap(region=>[Number(region.x),Number(region.x)+Number(region.width)]))].sort((a,b)=>a-b);
  let area=0;
  for(let index=0;index<edges.length-1;index++){
    const left=edges[index],right=edges[index+1];
    if(right<=left)continue;
    const intervals=regions.filter(region=>Number(region.x)<right&&Number(region.x)+Number(region.width)>left)
      .map(region=>[Number(region.y),Number(region.y)+Number(region.height)]).filter(([top,bottom])=>bottom>top).sort((a,b)=>a[0]-b[0]);
    let covered=0,start=null,end=null;
    for(const [top,bottom] of intervals){
      if(start===null){start=top;end=bottom;}
      else if(top<=end)end=Math.max(end,bottom);
      else{covered+=end-start;start=top;end=bottom;}
    }
    if(start!==null)covered+=end-start;
    area+=(right-left)*covered;
  }
  return area;
}

function assertPaymentMaskGeometry({sharedRegions,signers}){
  const shared=Array.isArray(sharedRegions)?sharedRegions:[];
  const rows=Array.isArray(signers)?signers:[];
  for(const region of shared){
    for(const signer of rows){
      if(paymentRegionsOverlap(region,signer.rowRegion)||paymentRegionsOverlap(region,signer.signatureField))
        throw fail("A shared field overlaps a signer-only payment row or signature area. Separate the markings before preparing copies.",422,"PAYMENT_SHEET_MASK_REGION_OVERLAP");
    }
  }
  for(let index=0;index<rows.length;index++){
    for(let other=index+1;other<rows.length;other++){
      const left=[rows[index].rowRegion,rows[index].signatureField],right=[rows[other].rowRegion,rows[other].signatureField];
      if(left.some(a=>right.some(b=>paymentRegionsOverlap(a,b))))
        throw fail("Two signers' payment rows or signature regions overlap. Each signer's information must be isolated.",422,"PAYMENT_SHEET_MASK_REGION_OVERLAP");
    }
  }
  const pages=[...new Set([...shared,...rows.flatMap(signer=>[signer.rowRegion,signer.signatureField])].map(region=>Number(region.page)))];
  for(const signer of rows){
    for(const page of pages){
      const visible=[...shared,...[signer.rowRegion,signer.signatureField]].filter(region=>Number(region.page)===page);
      if(paymentRegionUnionArea(visible)>7000+1e-7)
        throw fail("Marked signer regions expose more than 70% of page "+page+". Narrow the marked areas so unassigned payment details stay masked.",422,"PAYMENT_SHEET_MASK_COVERAGE_TOO_HIGH");
    }
  }
  return true;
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
  assertPaymentMaskGeometry({sharedRegions:input.sharedRegions,signers});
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

export async function assertSanitizedRasterPaymentPdf(bytes) {
  let pdf;
  try { pdf=await PDFDocument.load(new Uint8Array(bytes),{updateMetadata:false}); }
  catch { throw fail("The non-owner payment PDF could not be inspected for hidden content.",422,"PAYMENT_SHEET_COPY_SANITIZATION_FAILED"); }
  const failures=[];
  const metadata=[pdf.getTitle(),pdf.getAuthor(),pdf.getSubject(),pdf.getCreator(),pdf.getProducer()].some(value=>String(value||"").trim());
  if(metadata)failures.push("document-metadata");
  const forbiddenCatalog=[ "Names","Metadata","AcroForm","OCProperties","OpenAction","AA","AF" ];
  const catalogFlags=forbiddenCatalog.filter(name=>pdf.catalog.get(PDFName.of(name))!==undefined);
  if(catalogFlags.length)failures.push("catalog:"+catalogFlags.join(","));
  for(const [index,page] of pdf.getPages().entries()){
    const resourcesRef=page.node.Resources();
    const resources=resourcesRef?pdf.context.lookup(resourcesRef):null;
    const xObjectRef=resources?.get(PDFName.of("XObject"));
    const fontRef=resources?.get(PDFName.of("Font"));
    const xObjects=xObjectRef?pdf.context.lookup(xObjectRef):null;
    const fonts=fontRef?pdf.context.lookup(fontRef):null;
    const entries=xObjects&&typeof xObjects.entries==="function"?xObjects.entries():[];
    const imageOnly=entries.length>0&&entries.every(([,reference])=>{
      const object=pdf.context.lookup(reference);
      const subtype=object?.dict?.get?.(PDFName.of("Subtype"))||object?.get?.(PDFName.of("Subtype"));
      return subtype?.toString()==="/Image";
    });
    if(!imageOnly)failures.push("page-"+(index+1)+":non-image-xobject");
    if(fonts&&typeof fonts.entries==="function"&&fonts.entries().length>0)failures.push("page-"+(index+1)+":font-resource");
    const annotations=page.node.Annots();
    const annotationCount=typeof annotations?.size==="function"?annotations.size():annotations?.asArray?.().length??(annotations===undefined?0:1);
    if(annotationCount>0)failures.push("page-"+(index+1)+":annotations");
    if(page.node.Contents()===undefined)failures.push("page-"+(index+1)+":missing-content");
    for(const name of ["Metadata","OC","AA","AF"])if(page.node.get(PDFName.of(name))!==undefined)failures.push("page-"+(index+1)+":hidden-"+name.toLowerCase());
  }
  if(failures.length)throw fail("The non-owner payment PDF is not a flattened image-only copy ("+failures.join("; ")+").",422,"PAYMENT_SHEET_COPY_SANITIZATION_FAILED");
  return true;
}

export async function createIrreversibleSignerCopy({sourceBytes,originalHash,signer,sharedRegions,renderMaskedPdf}) {
  assertPaymentMaskGeometry({sharedRegions,signers:[signer]});
  if(typeof renderMaskedPdf!=="function") throw fail("Secure raster masking engine is unavailable. Sending is blocked; original PDF fallback is prohibited.",503,"PAYMENT_SHEET_MASKING_ENGINE_UNAVAILABLE");
  const result=await renderMaskedPdf({sourceBytes:new Uint8Array(sourceBytes),signer,sharedRegions,allowedRegions:[...sharedRegions,signer.rowRegion,signer.signatureField],maskAllUnmarked:true,rasterizeBeforeMask:true,stripTextAndAttachments:true});
  if(!result?.bytes||result.irreversible!==true||result.sourceContentRemoved!==true||result.maskedAllUnmarked!==true) throw fail("The signer copy could not be proven irreversibly masked. Sending is blocked.",422,"PAYMENT_SHEET_MASKING_NOT_VERIFIED");
  await assertSanitizedRasterPaymentPdf(result.bytes);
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


function stripPaymentPdfMetadata(pdf) {
  const trailerInfo=pdf.context.trailerInfo||{};
  pdf.context.trailerInfo=Object.fromEntries(Object.entries(trailerInfo).filter(([key])=>key!=="Info"));
  for(const key of ["Metadata","AcroForm","Names","OCProperties","OpenAction","AA","AF"])pdf.catalog.delete(PDFName.of(key));
  for(const page of pdf.getPages()){
    for(const name of ["Annots","Metadata","OC","AA","AF"])page.node.delete(PDFName.of(name));
    const resources=page.node.Resources?.();
    resources?.delete?.(PDFName.of("Properties"));
  }
  return pdf;
}

export function createRequesterPaymentDetailsPdf({record,row,particulars}) {
  if(!record||!row||!particulars||typeof particulars!=="object")throw fail("Confirmed signer payment particulars are required.",422,"PAYMENT_REQUESTER_PAYMENT_DETAILS_UNAVAILABLE");
  const method=String(row.paymentMethod||"");
  if(!METHODS.has(method))throw fail("Requester-declared payment method is invalid.",422,"PAYMENT_METHOD_INVALID");
  if(method==="bank_account"&&(!clean(particulars.bankName)||!clean(particulars.accountName)||!clean(particulars.accountNumber)))throw fail("Bank account details are incomplete.",422,"PAYMENT_PARTICULARS_INCOMPLETE");
  if(method==="mobile_money"&&(!clean(particulars.provider)||!clean(particulars.mobileNumber)||!clean(particulars.registeredName)))throw fail("Mobile-money details are incomplete.",422,"PAYMENT_PARTICULARS_INCOMPLETE");
  return (async()=>{
    const pdf=stripPaymentPdfMetadata(await PDFDocument.create({updateMetadata:false}));
    const page=pdf.addPage([595.28,841.89]),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
    let y=790;
    const line=(label,value,strong=false)=>{
      page.drawText(String(label||"").slice(0,72),{x:42,y,size:strong?12:9,font:strong?bold:font,color:rgb(.12,.16,.14)});
      y-=18;
      if(value!==undefined&&value!==null&&String(value)!==""){
        page.drawText(String(value).slice(0,120),{x:58,y,size:9,font,color:rgb(.12,.16,.14)});y-=19;
      }
    };
    line("IRPA CONFIDENTIAL PAYMENT PARTICULARS",null,true);
    line("Payment sheet reference",record.id);
    line("Document",record.title);
    line("Signer / account beneficiary",row.signerName);
    line("Amount authorised by requester",String(row.amount)+" "+String(row.currency));
    line("Payment mode declared by requester",method==="bank_account"?"Bank transfer":"Mobile money");
    if(method==="bank_account"){
      line("Bank",particulars.bankName);
      line("Account name",particulars.accountName);
      line("Account number",particulars.accountNumber);
      if(particulars.branch)line("Branch",particulars.branch);
      if(particulars.swiftCode)line("SWIFT / BIC",particulars.swiftCode);
    }else{
      line("Mobile-money provider",particulars.provider);
      line("Registered account name",particulars.registeredName);
      line("Mobile number",particulars.mobileNumber);
    }
    line("Signature status","SIGNED");
    line("Prepared by","IRPA Payment Sheet Gateway");
    line("Confidentiality","Requester-only document for effecting the authorised payment.");
    stripPaymentPdfMetadata(pdf);
    return pdf.save({updateMetadata:false});
  })();
}

export function createFinancePaymentPdf({record,rows}) {
  const eligible=rows.filter(row=>["SIGNED","PAID"].includes(row.status)&&row.confirmed===true&&row.flagged!==true&&
    (row.paymentMethod!=="mobile_money"||row.mobileNumberVerified===true));
  return (async()=>{
    const pdf=stripPaymentPdfMetadata(await PDFDocument.create({updateMetadata:false}));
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
    stripPaymentPdfMetadata(pdf);
    return pdf.save({updateMetadata:false});
  })();
}



export function resolvePaymentSheetRecordProvenance({input={},id="",actualDataGateOpen=false}={}) {
  const actual=actualDataGateOpen===true&&input?.dataMode==="ACTUAL"&&input?.actualDataConfirmed===true;
  return actual
    ? {recordOrigin:"ACTUAL",environment:"ACTUAL",trialData:false,fixture:false,fixtureRunId:null}
    : {recordOrigin:"TRIAL",environment:"TRIAL",trialData:true,fixture:true,fixtureRunId:String(id||"").slice(0,120)};
}

export function createPaymentSheetService({meta,storage,env,renderMaskedPdf,notifyRequester,sendInvitation,audit,resolvePaymentFinanceAuthority,resolveActualDataGate,resolvePaymentSheetAuthoriserCandidates,assertPaymentSheetAuthoriserEligible,resolvePaymentSheetFinanceAttendant,verifyPaymentSheetExecutiveDirector,now=()=>new Date()}={}) {
  if(!meta||!storage) throw new Error("Payment Sheet metadata and private storage adapters are required.");
  const secret=()=>env?.IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY||"";
  const actualDataGateOpen=async()=>typeof resolveActualDataGate==="function"&&await resolveActualDataGate()===true;
  const resolveCurrentFinanceAttendant=async uid=>{
    if(typeof resolvePaymentSheetFinanceAttendant!=="function")throw fail("Employee Register / Member Register Finance-attendant lookup is unavailable.",503,"PAYMENT_SHEET_FINANCE_ATTENDANT_RESOLVER_UNAVAILABLE");
    const current=await resolvePaymentSheetFinanceAttendant(String(uid||""));
    if(!current?.uid||String(current.uid)!==String(uid||""))throw fail("Select an active Employee Register or Member Register identity for the Finance attendant.",422,"PAYMENT_SHEET_FINANCE_ATTENDANT_INVALID");
    if(!["employees","members"].includes(String(current.sourceCollection||"")))throw fail("The Finance attendant must be resolved from an Employee Register or Member Register record.",403,"PAYMENT_SHEET_FINANCE_ATTENDANT_SOURCE_INVALID");
    return {uid:String(current.uid),sourceCollection:String(current.sourceCollection),sourceRecordId:String(current.sourceRecordId||""),displayName:String(current.displayName||current.uid),engagementType:current.engagementType?String(current.engagementType):null};
  };
  const currentFinanceAttendantForRecord=async record=>{
    const uid=String(record.financeAttendantUid||"").trim();
    if(!uid)throw fail("This payment sheet has no assigned Finance attendant.",403,"PAYMENT_SHEET_FINANCE_ATTENDANT_NOT_ASSIGNED");
    return resolveCurrentFinanceAttendant(uid);
  };
  const isPaymentSheetExecutiveDirector=async actor=>typeof verifyPaymentSheetExecutiveDirector==="function"&&await verifyPaymentSheetExecutiveDirector(actor)===true;
  const selectCurrentAuthoriser=async requesterUid=>{
    if(typeof resolvePaymentSheetAuthoriserCandidates!=="function")throw fail("The Employee Register and active ED-delegation resolver is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE");
    const resolved=await resolvePaymentSheetAuthoriserCandidates(String(requesterUid||""));
    const candidates=Array.isArray(resolved)?resolved.filter(item=>item&&String(item.uid||"").trim()&&String(item.uid)!==String(requesterUid||"")):[];
    if(!candidates.length)throw fail("No non-requester payment-sheet AUTHORISER is currently eligible in the Employee Register and ED-delegation records.",403,"PAYMENT_SHEET_AUTHORISER_UNAVAILABLE");
    const isExecutiveDirector=item=>[item.authorityRole,item.appointmentTitle].some(value=>String(value||"").trim().toLowerCase().replace(/[^a-z]/g,"")==="executivedirector");
    const chosen=candidates.find(isExecutiveDirector)||candidates[0];
    const email=clean(chosen.email).toLowerCase();
    if(!email||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))throw fail("The selected Employee Register authoriser has no valid registered email address for the existing e-signature email link.",503,"PAYMENT_SHEET_AUTHORISER_EMAIL_UNAVAILABLE");
    return {uid:String(chosen.uid),displayName:String(chosen.displayName||chosen.uid),email,authorityRole:String(chosen.authorityRole||""),appointmentTitle:String(chosen.appointmentTitle||""),delegated:chosen.delegated===true,delegationId:chosen.delegationId||null,edUid:chosen.edUid||null,delegationScope:chosen.delegationScope||null,ruleVersion:String(chosen.ruleVersion||""),employeeRegisterId:String(chosen.employeeRegisterId||chosen.uid)};
  };
  const revalidateCurrentAuthoriser=async(record,actor)=>{
    if(typeof assertPaymentSheetAuthoriserEligible!=="function")throw fail("The Employee Register authoriser recheck is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RECHECK_UNAVAILABLE");
    if(!record.authoriser?.uid||String(actor?.uid||"")!==String(record.authoriser.uid)||String(actor?.uid||"")===String(record.requesterUid||""))throw fail("Only the current non-requester AUTHORISER may decide payment rows.",403,"PAYMENT_SHEET_AUTHORISER_FORBIDDEN");
    const current=await assertPaymentSheetAuthoriserEligible({requesterUid:String(record.requesterUid),authoriserUid:String(actor.uid)});
    if(String(current?.uid||"")!==String(actor.uid))throw fail("The AUTHORISER is no longer eligible in the current Employee Register and active ED-delegation records.",403,"PAYMENT_SHEET_AUTHORISER_CHANGED");
    const registeredEmail=clean(current.email).toLowerCase();
    if(!registeredEmail||registeredEmail!==clean(actor.email).toLowerCase())throw fail("The authenticated email does not match the current Employee Register authoriser identity.",403,"PAYMENT_SHEET_AUTHORISER_EMAIL_MISMATCH");
    return current;
  };
  const refreshAuthoriser=async(record,{appUrl,sendLink}={})=>{
    const current=await selectCurrentAuthoriser(record.requesterUid),previous=record.authoriser||{};
    const changed=String(previous.uid||"")!==current.uid||String(previous.delegationId||"")!==String(current.delegationId||"")||String(previous.authorityRole||"")!==current.authorityRole;
    if(changed){
      record.authoriser=current;record.authoriserAssignedAt=now().toISOString();record.authoriserNotificationStatus="NOT_SENT";
      await appendAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_RESOLVED",actorUid:"SYSTEM",authoriserUid:current.uid,authorityRole:current.authorityRole,delegated:current.delegated,delegationId:current.delegationId,ruleVersion:current.ruleVersion,at:now().toISOString()});
      await saveRecord(record);
    }
    if(record.authoriserNotificationStatus!=="SENT"&&typeof sendLink==="function"&&/^https:\/\//i.test(String(appUrl||""))){
      try{
        const link=String(appUrl).replace(/\/$/,"")+"/?emailSignToken="+encodeURIComponent("irpa-payment-authoriser."+record.id);
        const sent=await sendLink({email:current.email,link,kind:"authoriser"});
        if(sent?.accepted!==true)throw new Error("Payment-sheet authoriser email was not accepted by the mail transport.");
        record.authoriserNotificationStatus="SENT";record.authoriserNotifiedAt=now().toISOString();
      }catch(error){
        record.authoriserNotificationStatus="FAILED";record.authoriserNotificationFailureCode=String(error?.code||"MAIL_DELIVERY_FAILED");
        await appendAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_NOTIFICATION_FAILED",actorUid:"SYSTEM",authoriserUid:current.uid,code:record.authoriserNotificationFailureCode,at:now().toISOString()});
      }
      await saveRecord(record);
    }
    return current;
  };
  const getRecord=async id=>{const value=await meta.get("paymentSheets",id);if(!value)throw fail("Payment sheet not found.",404,"PAYMENT_SHEET_NOT_FOUND");return value;};
  const saveRecord=async record=>{await meta.update("paymentSheets",record.id,record);return record;};
  const provenanceFields=record=>({recordOrigin:record.recordOrigin,environment:record.environment,trialData:record.trialData===true,fixture:record.fixture===true,fixtureRunId:record.fixtureRunId||null,confidentialityLevel:record.confidentialityLevel||"L2"});
  const appendAudit=async(record,event)=>{record.audit.push(event);if(typeof audit?.write==="function")await audit.write(crypto.randomUUID(),{paymentSheetId:record.id,...provenanceFields(record),...event});};
  const appendReadAudit=async(record,{event,actorOffice,actorUid,capacity})=>meta.create("paymentSheets_audit",crypto.randomUUID(),{paymentSheetId:record.id,...provenanceFields(record),event,actorOffice:String(actorOffice||"UNKNOWN_OFFICE"),actorUid:String(actorUid||""),capacity:String(capacity||"UNKNOWN_CAPACITY"),at:now().toISOString()});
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
  const buildCompiledSheet=async(record,{baseStorageId=record.originalStorageId,signerIds=null}={})=>{
    const original=await privateGet(baseStorageId);
    const pdf=await PDFDocument.load(original,{updateMetadata:false});
    const selected=signerIds?new Set(signerIds.map(String)):null;
    const textFont=await pdf.embedFont(StandardFonts.Helvetica);
    const drawFieldText=(field,value)=>{if(!field||!String(value||"").trim())return;const target=pdf.getPages()[Number(field.page||1)-1];if(!target)throw fail("A signer name or date field references a missing source page.",422,"PAYMENT_SHEET_TEXT_FIELD_INVALID");const box=target.getCropBox(),x=Number(field.x)*box.width/100+box.x,y=box.y+box.height-(Number(field.y)+Number(field.height))*box.height/100,w=Number(field.width)*box.width/100,h=Number(field.height)*box.height/100,size=Math.max(6,Math.min(9,h*.72));target.drawText(String(value).slice(0,80),{x,y:y+Math.max(1,(h-size)/2),size,font:textFont,maxWidth:w,color:rgb(0,0,0)});};
    for(const row of record.signers||[]){
      if(!["SIGNED","PAID"].includes(String(row.status))||!row.signatureStorageId||(selected&&!selected.has(String(row.signerId))))continue;
      const payloadBytes=await privateGet(row.signatureStorageId);
      let payload;
      try{payload=JSON.parse(new TextDecoder().decode(payloadBytes));}catch{throw fail("A stored signer signature could not be read for requester compilation.",409,"PAYMENT_COMPILED_SIGNATURE_INVALID");}
      const field=row.signatureField||{},page=pdf.getPages()[Number(field.page||1)-1];
      if(!page)throw fail("A signer signature field references a missing source page.",422,"PAYMENT_SHEET_SIGNATURE_FIELD_INVALID");
      const crop=page.getCropBox(),x=Number(field.x)*crop.width/100+crop.x,y=crop.y+crop.height-(Number(field.y)+Number(field.height))*crop.height/100,w=Number(field.width)*crop.width/100,h=Number(field.height)*crop.height/100;
      if(payload.type==="drawn"&&String(payload.value||"").startsWith("data:image/png;base64,")){
        const raw=payload.value.slice("data:image/png;base64,".length),imageBytes=Uint8Array.from(atob(raw),character=>character.charCodeAt(0)),image=await pdf.embedPng(imageBytes),scale=Math.min(w/image.width,h/image.height),width=image.width*scale,height=image.height*scale;
        page.drawImage(image,{x:x+(w-width)/2,y:y+(h-height)/2,width,height});
      }else if(payload.type==="typed"&&String(payload.value||"").trim()){
        const font=await pdf.embedFont(StandardFonts.HelveticaOblique),size=Math.max(7,Math.min(18,h*0.6));
        page.drawText(String(payload.value).slice(0,120),{x,y:y+Math.max(1,(h-size)/2),size,font,maxWidth:w,color:rgb(0,0,0)});
      }else throw fail("A stored signer signature has an unsupported format.",409,"PAYMENT_COMPILED_SIGNATURE_INVALID");
      drawFieldText(row.nameField,payload.signerName);
      drawFieldText(row.dateField,payload.signedDate);
    }
    const bytes=new Uint8Array(await pdf.save({useObjectStreams:false,updateMetadata:false}));
    const hash=await sha256Hex(bytes),storageId=await privatePut("payment-sheets/"+record.id+"/requester-compiled.pdf",bytes);
    return {storageId,hash};
  };
  const ownerSessionValid=async(record,token,user)=>{
    const value=String(token||"");
    return Boolean(record.ownerCollectionLinkStatus==="SENT"&&user?.emailVerified===true&&clean(user?.email).toLowerCase()===String(record.ownerCollectionEmail||"").toLowerCase()&&value&&await sha256Hex(value)===String(record.ownerCollectionSessionHash||"")&&String(record.ownerCollectionSessionUid||"")===String(user?.uid||"")&&Date.parse(String(record.ownerCollectionSessionExpiresAt||""))>now().getTime());
  };
  return Object.freeze({
    async acceptPayerTerms({id,actor,termsVersion}) {
      const record=await getRecord(id);
      if(!secret())throw fail("The existing payment-particulars encryption key is not configured; invitations are blocked.",503,"PAYMENT_SHEET_ENCRYPTION_UNAVAILABLE");
      if(String(actor?.uid||"")!==String(record.requesterUid)||String(actor?.uid||"")!==String(record.documentOwnerUid))throw fail("Only the authenticated payer may accept payment terms.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      if(record.status!=="PREPARED")throw fail("Payer terms must be accepted before invitations are sent.",409,"PAYMENT_TERMS_STATE");
      const version=String(termsVersion||"");
      if(version!=="IRPA-PAYMENT-TERMS-2026-12-v1")throw fail("The payment terms version is not recognised.",422,"PAYMENT_TERMS_VERSION_INVALID");
      record.termsVersion=version;record.termsAcceptedAt=now().toISOString();record.termsAcceptedByUid=String(actor.uid);
      await appendAudit(record,{event:"PAYMENT_TERMS_ACCEPTED",actorUid:String(actor.uid),at:record.termsAcceptedAt,version});
      await saveRecord(record);
      return {ok:true,termsVersion:version,acceptedAt:record.termsAcceptedAt};
    },
    async dispatchInvitations({id,actor,appUrl,sendLink}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid)||String(actor?.uid||"")!==String(record.documentOwnerUid))throw fail("Only the authenticated document owner may send this payment sheet.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      record.requesterEmail=clean(actor?.email).toLowerCase();
      const retrying=record.status==="INVITATION_FAILURE";
      if(record.status!=="PREPARED"&&!retrying)throw fail("This payment sheet is not ready for dispatch or a failed-delivery recovery.",409,"PAYMENT_SHEET_DISPATCH_STATE");
      if(record.termsAcceptedByUid!==String(actor.uid)||record.termsVersion!=="IRPA-PAYMENT-TERMS-2026-12-v1"||!record.termsAcceptedAt)throw fail("The payer must accept the current payment terms before dispatch.",409,"PAYMENT_TERMS_REQUIRED");
      if(typeof sendLink!=="function")throw fail("Payment-sheet mail transport is unavailable.",503,"PAYMENT_SHEET_MAIL_UNAVAILABLE");
      record.ownerCollectionLinkId=id;
      record.ownerCollectionLinkIssuedAt=record.ownerCollectionLinkIssuedAt||now().toISOString();
      const base=String(appUrl||"").replace(/\/$/,"");
      if(!/^https:\/\//i.test(base))throw fail("A secure application URL is required for payment-sheet links.",503,"PAYMENT_SHEET_APP_URL_UNAVAILABLE");
      const ownerLink=base+"/?emailSignToken="+encodeURIComponent("irpa-payment-owner."+id);
      const authoriser=await refreshAuthoriser(record,{appUrl:base,sendLink});
      record.status="DISPATCHING";
      await appendAudit(record,{event:retrying?"PAYMENT_SHEET_DISPATCH_RETRY_STARTED":"PAYMENT_SHEET_DISPATCH_STARTED",actorUid:String(actor.uid),at:now().toISOString(),signerCount:record.signers.length});
      await saveRecord(record);
      let saveQueue=Promise.resolve();
      const persistDispatchProgress=()=>{
        saveQueue=saveQueue.then(()=>saveRecord(record));
        return saveQueue;
      };
      const signerTasks=record.signers.map(async row=>{
        if(row.invitationStatus==="SENT")return {signerId:row.signerId,status:"ALREADY_SENT"};
        const previousTokenHash=String(row.tokenHash||"");
        const tokenSecret=randomHex(32);
        const issued=await issueEmailSigningLink({envelopeId:id,signerId:row.signerId,email:row.email,now:now(),secret:tokenSecret,expiresAt:new Date(now().getTime()+7*24*60*60*1000).toISOString()});
        row.paymentInvitationExpiresAt=issued.record.expiresAt;
        row.emailLinkTokenHistory=[...(row.emailLinkTokenHistory||[]),...(previousTokenHash?[{tokenHash:previousTokenHash,status:"replaced",replacedAt:now().toISOString()}]:[])].slice(-20);
        row.tokenHash=issued.record.tokenHash;row.emailHash=issued.record.emailHash;row.emailLinkStatus="issued";
        row.emailLinkSessions=[];
        const token=id+"."+row.signerId+"."+issued.token;
        const link=base+"/?emailSignToken="+encodeURIComponent("irpa-payment-signer."+token);
        let delivery;
        try{
          const sent=await sendLink({email:row.email,link,kind:"signer"});
          if(sent?.accepted!==true)throw new Error("Payment-sheet signer email was not accepted by SMTP.");
          row.invitationStatus="SENT";delivery={signerId:row.signerId,status:"SENT"};
        }catch(error){
          row.invitationStatus="FAILED";delivery={signerId:row.signerId,status:"FAILED",code:String(error?.code||"MAIL_DELIVERY_FAILED")};
        }
        await persistDispatchProgress();
        return delivery;
      });
      const authoriserTask=(async()=>{
        if(record.authoriserNotificationStatus==="SENT")return {status:"ALREADY_SENT",authoriserUid:authoriser.uid};
        try{
          const authoriserLink=base+"/?emailSignToken="+encodeURIComponent("irpa-payment-authoriser."+id);
          const sent=await sendLink({email:authoriser.email,link:authoriserLink,kind:"authoriser"});
          if(sent?.accepted!==true)throw new Error("Payment-sheet authoriser email was not accepted by SMTP.");
          record.authoriserNotificationStatus="SENT";record.authoriserNotifiedAt=now().toISOString();
          return {status:"SENT",authoriserUid:authoriser.uid};
        }catch(error){
          record.authoriserNotificationStatus="FAILED";record.authoriserNotificationFailureCode=String(error?.code||"MAIL_DELIVERY_FAILED");
          await appendAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_NOTIFICATION_FAILED",actorUid:"SYSTEM",authoriserUid:authoriser.uid,code:record.authoriserNotificationFailureCode,at:now().toISOString()});
          return {status:"FAILED",authoriserUid:authoriser.uid};
        }finally{await persistDispatchProgress();}
      })();
      const ownerTask=(async()=>{
        if(record.ownerCollectionLinkStatus==="SENT")return;
        try{
          const sent=await sendLink({email:record.ownerCollectionEmail,link:ownerLink,kind:"owner"});
          if(sent?.accepted!==true)throw new Error("Payment-sheet owner email was not accepted by SMTP.");
          record.ownerCollectionLinkSentAt=now().toISOString();record.ownerCollectionLinkStatus="SENT";
        }catch(error){
          record.ownerCollectionLinkStatus="FAILED";
          await appendAudit(record,{event:"PAYMENT_OWNER_COLLECTION_LINK_FAILED",at:now().toISOString(),code:String(error?.code||"MAIL_DELIVERY_FAILED")});
        }
        await persistDispatchProgress();
      })();
      const [deliveries,authoriserDelivery]=await Promise.all([Promise.all(signerTasks),authoriserTask,ownerTask]).then(results=>[results[0],results[1]]);
      for(const row of record.signers)if(row.invitationStatus==="SENT"&&row.workflowStatus==="PENDING")row.workflowStatus="SENT";
      record.status=record.signers.every(row=>row.invitationStatus==="SENT")&&record.ownerCollectionLinkStatus==="SENT"&&authoriserDelivery.status==="SENT"?"INVITATIONS_SENT":"INVITATION_FAILURE";
      await appendAudit(record,{event:"PAYMENT_SHEET_INVITATIONS_DISPATCHED",actorUid:String(actor.uid),at:now().toISOString(),deliveries:deliveries.map(({signerId,status})=>({signerId,status})),ownerLinkStatus:record.ownerCollectionLinkStatus||"NOT_SENT",authoriserUid:authoriser.uid,authoriserNotificationStatus:record.authoriserNotificationStatus||"NOT_SENT",retry:retrying,signingMode:"PARALLEL"});
      await saveRecord(record);
      return {id,status:record.status,signers:deliveries,ownerCollectionLinkStatus:record.ownerCollectionLinkStatus,authoriserNotificationStatus:record.authoriserNotificationStatus,signingMode:"PARALLEL"};
    },
    async openSigner({id,signerId,token,user}) {
      const record=await getRecord(id),row=record.signers.find(item=>item.signerId===String(signerId));
      if(!row||row.invitationStatus!=="SENT"||user?.emailVerified!==true||clean(user?.email).toLowerCase()!==String(row.email||"").toLowerCase())throw fail("This signer invitation is unavailable to this account.",403,"PAYMENT_SHEET_SIGNER_IDENTITY_FORBIDDEN");
      if(row.emailHash&&await sha256Hex(new TextEncoder().encode(clean(row.email).toLowerCase()))!==String(row.emailHash))throw fail("The invitation recipient no longer matches the email address recorded when the link was issued.",403,"PAYMENT_SHEET_SIGNER_IDENTITY_FORBIDDEN");
      if(["SIGNED","PAID"].includes(String(row.status)))throw fail("This payment row has already been signed. Signed document copies are available only to the document owner, never to a signer.",409,"PAYMENT_SHEET_SIGNER_ALREADY_SIGNED");
      const invitationExpiry=Date.parse(String(row.paymentInvitationExpiresAt||""));
      if(!Number.isFinite(invitationExpiry)||invitationExpiry<=now().getTime())throw fail("This payment-sheet invitation has expired or has no expiry. Contact the document owner for a new invitation.",410,"PAYMENT_SHEET_INVITATION_EXPIRED");
      const inspected=await inspectEmailSigningLink({token,envelope:{id,status:"InProgress"},signer:{id:row.signerId,status:row.status,identityType:"email-link",tokenHash:row.tokenHash,emailLinkStatus:row.emailLinkStatus,paymentInvitationExpiresAt:row.paymentInvitationExpiresAt,emailLinkTokenHistory:row.emailLinkTokenHistory||[]},now:now()});
      if(!inspected.ok)throw fail("This signer invitation is unavailable.",401,"PAYMENT_SHEET_SIGNER_LINK_INVALID");
      if(row.uid&&String(row.uid)!==String(user.uid))throw fail("This signer invitation is bound to another account.",403,"PAYMENT_SHEET_SIGNER_IDENTITY_FORBIDDEN");
      row.uid=String(user.uid);
      const session=createFreshSigningSession({envelopeId:id,signerId:row.signerId});
      const sessionHash=await sha256Hex(session.secret),expiresAt=new Date(now().getTime()+15*60*1000).toISOString();
      row.emailLinkStatus="opened";
      row.emailLinkSessions=[...(row.emailLinkSessions||[]).filter(item=>item.status==="active"),{tokenHash:sessionHash,status:"active",createdAt:now().toISOString(),expiresAt}];
      row.sessionTokenHash=sessionHash;row.sessionExpiresAt=expiresAt;
      await appendAudit(record,{event:"PAYMENT_SIGNER_EMAIL_VERIFIED",actorUid:String(user.uid),signerId:row.signerId,at:now().toISOString()});
      await saveRecord(record);
      const particulars=row.particularsCiphertext?await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}):null;
      return {ok:true,id,signer:{signerId:row.signerId,name:row.signerName,status:row.status,signatureField:row.signatureField,amount:row.amount,dailyAmount:row.dailyAmount,days:row.days,currency:row.currency,paymentMethod:row.paymentMethod,particularsMode:row.particularsMode,particulars,particularsVersion:Number(row.particularsVersion||0),particularsReady:Boolean(row.particularsCiphertext),sessionToken:session.token,sessionExpiresAt:expiresAt}};
    },
    async signerCopyForSession({id,signerId,sessionToken,user}) {
      const record=await getRecord(id),row=record.signers.find(item=>item.signerId===String(signerId));
      if(["SIGNED","PAID"].includes(String(row?.status)))throw fail("A signer cannot retrieve a payment-sheet PDF after signing.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      const parts=String(sessionToken||"").split(".");
      const valid=parts.length===3&&parts[0]===id&&parts[1]===String(signerId)&&await sha256Hex(parts[2])===String(row?.sessionTokenHash||"");
      if(!row||!valid||Date.parse(String(row.sessionExpiresAt||""))<=now().getTime()||row.sessionTokenHash===null||String(row.uid||"")!==String(user?.uid||"")||user?.emailVerified!==true||clean(user?.email).toLowerCase()!==String(row.email||"").toLowerCase())throw fail("This signer copy is unavailable to this verified session.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      const asset=record.signerCopies.find(item=>item.signerId===row.signerId);
      if(!asset||asset.originalHash!==record.originalHash)throw fail("Signer-copy source hash binding failed.",409,"PAYMENT_SHEET_HASH_BINDING_FAILED");
      const bytes=await privateGet(asset.storageId);
      if(await sha256Hex(bytes)!==asset.copyHash)throw fail("Signer-copy integrity check failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
      await appendReadAudit(record,{event:"PAYMENT_SIGNER_MASKED_COPY_READ",actorOffice:"ASSIGNED_SIGNER",actorUid:user?.uid,capacity:"VERIFIED_SIGNER"});
      return {bytes,hash:asset.copyHash};
    },
    async signPaymentRow({id,signerId,sessionToken,signature,consent,confirmParticulars=false,particularsVersion,user,sendOwnerNotice,appUrl}) {
      if(consent!==true)throw fail("Consent to sign electronically is required.",400,"PAYMENT_SHEET_SIGN_CONSENT_REQUIRED");
      if(confirmParticulars!==true)throw fail("Confirm that your payment particulars are correct before signing.",400,"PAYMENT_SHEET_PARTICULARS_CONFIRMATION_REQUIRED");
      const record=await getRecord(id),index=record.signers.findIndex(item=>item.signerId===String(signerId));
      if(index<0)throw fail("Signer assignment not found.",404,"PAYMENT_SHEET_SIGNER_NOT_FOUND");
      const row=record.signers[index],parts=String(sessionToken||"").split(".");
      const valid=parts.length===3&&parts[0]===id&&parts[1]===String(signerId)&&await sha256Hex(parts[2])===String(row.sessionTokenHash||"");
      if(!valid||Date.parse(String(row.sessionExpiresAt||""))<=now().getTime()||String(row.uid||"")!==String(user?.uid||"")||user?.emailVerified!==true||clean(user?.email).toLowerCase()!==String(row.email||"").toLowerCase())throw fail("An active verified signer session is required.",403,"PAYMENT_SHEET_SIGN_SESSION_FORBIDDEN");
      if(row.status==="SIGNED")return {ok:true,idempotent:true,status:"SIGNED"};
      if(!["PENDING","RESIGN_REQUIRED"].includes(String(row.status)))throw fail("This signer row is not awaiting a signature.",409,"PAYMENT_SHEET_SIGN_STATE");
      if(!row.particularsCiphertext)throw fail("Payment particulars must be entered before signing.",409,"PAYMENT_SHEET_PARTICULARS_REQUIRED");
      if(Number(particularsVersion)!==Number(row.particularsVersion||0))throw fail("Payment particulars changed. Refresh and review them again before signing.",409,"PAYMENT_PARTICULARS_CHANGED");
      const checked=await validateSignatureInput(signature),paymentParticulars=await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}),signedName=clean(paymentParticulars.accountName||paymentParticulars.registeredName).slice(0,80),signedDate=now().toISOString().slice(0,10),asset=record.signerCopies.find(item=>item.signerId===row.signerId);
      if(!asset)throw fail("The private signer PDF is unavailable.",404,"PAYMENT_SHEET_ASSET_NOT_FOUND");
      const source=await privateGet(asset.storageId);
      if(await sha256Hex(source)!==asset.copyHash)throw fail("Signer-copy integrity check failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
      const pdf=stripPaymentPdfMetadata(await PDFDocument.load(source,{updateMetadata:false})),field=row.signatureField,page=pdf.getPages()[Number(field?.page||1)-1];
      if(!page)throw fail("The signature field references a missing page.",422,"PAYMENT_SHEET_SIGNATURE_FIELD_INVALID");
      const crop=page.getCropBox(),x=Number(field.x)*crop.width/100+crop.x,y=crop.y+crop.height-(Number(field.y)+Number(field.height))*crop.height/100,w=Number(field.width)*crop.width/100,h=Number(field.height)*crop.height/100;
      if(checked.type==="drawn"){
        const raw=checked.value.slice("data:image/png;base64,".length),bytes=Uint8Array.from(atob(raw),character=>character.charCodeAt(0)),image=await pdf.embedPng(bytes),scale=Math.min(w/image.width,h/image.height),width=image.width*scale,height=image.height*scale;
        page.drawImage(image,{x:x+(w-width)/2,y:y+(h-height)/2,width,height});
      }else{
        const font=await pdf.embedFont(StandardFonts.HelveticaOblique),size=Math.max(7,Math.min(18,h*0.6));
        page.drawText(checked.value,{x,y:y+Math.max(1,(h-size)/2),size,font,maxWidth:w,color:rgb(0,0,0)});
      }
      const textFont=await pdf.embedFont(StandardFonts.Helvetica);
      const drawTextField=(targetField,value)=>{if(!targetField||!String(value||"").trim())return;const box=page.getCropBox(),tx=Number(targetField.x)*box.width/100+box.x,ty=box.y+box.height-(Number(targetField.y)+Number(targetField.height))*box.height/100,tw=Number(targetField.width)*box.width/100,th=Number(targetField.height)*box.height/100,size=Math.max(6,Math.min(9,th*.72));page.drawText(String(value).slice(0,80),{x:tx,y:ty+Math.max(1,(th-size)/2),size,font:textFont,maxWidth:tw,color:rgb(0,0,0)});};
      drawTextField(row.nameField,signedName);drawTextField(row.dateField,signedDate);
      stripPaymentPdfMetadata(pdf);
      const signedBytes=new Uint8Array(await pdf.save({useObjectStreams:false,addDefaultPage:false,updateMetadata:false}));
      if(signedBytes.length>15*1024*1024)throw fail("Signed payment-sheet copy exceeds the 15 MB limit.",413,"PAYMENT_SHEET_SIGNED_COPY_TOO_LARGE");
      const signedHash=await sha256Hex(signedBytes),at=now().toISOString(),signaturePayload=new TextEncoder().encode(JSON.stringify({type:checked.type,value:checked.value,signerName:signedName,signedDate}));
      const previousCompiledStorageId=record.compiledSheetStorageId||null;
      const previousRequesterPaymentDetailsStorageId=row.requesterPaymentDetailsStorageId||null;
      let signedStorageId=null,signatureStorageId=null,requesterPaymentDetailsStorageId=null,requesterPaymentDetailsHash=null,compiled=null;
      try{
        signedStorageId=await privatePut("payment-sheets/"+id+"/signers/"+row.signerId+"/signed.pdf",signedBytes);
        const requesterPaymentDetailsBytes=await createRequesterPaymentDetailsPdf({record,row,particulars:paymentParticulars});
        requesterPaymentDetailsStorageId=await privatePut("payment-sheets/"+id+"/signers/"+row.signerId+"/requester-payment-details.pdf",requesterPaymentDetailsBytes);
        requesterPaymentDetailsHash=await sha256Hex(requesterPaymentDetailsBytes);
        signatureStorageId=await privatePut("payment-sheets/"+id+"/signers/"+row.signerId+"/signature.json",signaturePayload,"application/json");
        Object.assign(row,markEmailSignerSigned(row,at),{
          status:"SIGNED",workflowStatus:"SIGNED",confirmed:true,signedAt:at,signerName:signedName,signatureType:checked.type,
          signatureHash:await sha256Hex(checked.value),signedHash,signedStorageId,signatureStorageId,
          requesterPaymentDetailsStorageId,requesterPaymentDetailsHash,
          sessionTokenHash:null,sessionExpiresAt:null
        });
        record.status=record.signers.every(item=>item.status==="SIGNED"||item.status==="PAID")?"SIGNED":"IN_PROGRESS";
        const rebuildCompiledFromSource=row.status==="SIGNED"&&record.signers[index].signatureHistory?.length>0;
        compiled=await buildCompiledSheet(record,rebuildCompiledFromSource?{}:{baseStorageId:previousCompiledStorageId||record.originalStorageId,signerIds:[row.signerId]});
        record.compiledSheetStorageId=compiled.storageId;record.compiledSheetHash=compiled.hash;record.compiledSheetUpdatedAt=at;
        await appendAudit(record,{event:"PAYMENT_SIGNER_SIGNED",actorUid:String(user.uid),signerId:row.signerId,at,signedHash,compiledSheetHash:compiled.hash});
        await saveRecord(record);
        if(previousCompiledStorageId&&previousCompiledStorageId!==compiled.storageId){try{await storage.delete?.(previousCompiledStorageId);}catch{/* A committed signing operation must not be rolled back by best-effort stale-snapshot cleanup. */}}
        if(previousRequesterPaymentDetailsStorageId&&previousRequesterPaymentDetailsStorageId!==requesterPaymentDetailsStorageId){try{await storage.delete?.(previousRequesterPaymentDetailsStorageId);}catch{/* Retain the committed signing state if stale detail cleanup fails. */}}
      }catch(error){
        for(const storageId of [signedStorageId,signatureStorageId,requesterPaymentDetailsStorageId,compiled?.storageId].filter(Boolean))await storage.delete?.(storageId).catch?.(()=>{});
        throw error;
      }
      let notificationStatus="NOT_CONFIGURED";
      if(typeof sendOwnerNotice==="function"){
        const link=String(appUrl||"").replace(/\/$/,"")+"/?emailSignToken="+encodeURIComponent("irpa-payment-owner."+id);
        try{const sent=await sendOwnerNotice({email:record.requesterEmail||record.ownerCollectionEmail,link,kind:"requester-notice"});if(sent?.accepted!==true)throw new Error("Requester notification was not accepted by SMTP.");notificationStatus="SENT";await appendAudit(record,{event:"PAYMENT_REQUESTER_NOTIFIED",actorUid:String(user.uid),signerId:row.signerId,at:now().toISOString()});}
        catch(error){notificationStatus="FAILED";await appendAudit(record,{event:"PAYMENT_REQUESTER_NOTIFICATION_FAILED",actorUid:String(user.uid),signerId:row.signerId,at:now().toISOString(),code:String(error?.code||"MAIL_DELIVERY_FAILED")});}
      }
      if(notificationStatus!=="NOT_CONFIGURED")await saveRecord(record);
      return {ok:true,status:row.status,allSigned:record.status==="SIGNED",signedAt:at,notificationStatus,compiledSheetHash:record.compiledSheetHash};
    },
    async requesterSignedDocument({id,signerId,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid))throw fail("Only the requester may retrieve a signed payment document.",403,"PAYMENT_REQUESTER_SIGNED_DOCUMENT_FORBIDDEN");
      const row=record.signers.find(item=>item.signerId===String(signerId));
      if(!row||row.status!=="SIGNED"&&row.status!=="PAID"||!row.signedStorageId)throw fail("The signed payment document is not available.",404,"PAYMENT_REQUESTER_SIGNED_DOCUMENT_UNAVAILABLE");
      const bytes=await privateGet(row.signedStorageId);
      if(await sha256Hex(bytes)!==String(row.signedHash||""))throw fail("The signed payment document failed its integrity check.",409,"PAYMENT_REQUESTER_SIGNED_DOCUMENT_HASH_MISMATCH");
      await appendReadAudit(record,{event:"PAYMENT_REQUESTER_SIGNED_DOCUMENT_READ",actorOffice:"REQUESTER",actorUid:actor?.uid,capacity:"REQUESTER"});
      return {bytes,hash:row.signedHash,signerId:row.signerId};
    },
    async requesterPaymentDetailsDocument({id,signerId,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid))throw fail("Only the requester may retrieve payment particulars.",403,"PAYMENT_REQUESTER_PAYMENT_DETAILS_FORBIDDEN");
      const row=record.signers.find(item=>item.signerId===String(signerId));
      if(!row||!["SIGNED","PAID"].includes(String(row.status))||row.confirmed!==true||row.flagged===true||!row.requesterPaymentDetailsStorageId)throw fail("The Gateway payment particulars document is not available until the signer has signed and confirmed the details.",404,"PAYMENT_REQUESTER_PAYMENT_DETAILS_UNAVAILABLE");
      const bytes=await privateGet(row.requesterPaymentDetailsStorageId);
      if(await sha256Hex(bytes)!==String(row.requesterPaymentDetailsHash||""))throw fail("The Gateway payment particulars document failed its integrity check.",409,"PAYMENT_REQUESTER_PAYMENT_DETAILS_HASH_MISMATCH");
      await appendReadAudit(record,{event:"PAYMENT_REQUESTER_PAYMENT_DETAILS_DOCUMENT_READ",actorOffice:"REQUESTER",actorUid:actor?.uid,capacity:"REQUESTER"});
      return {bytes,hash:row.requesterPaymentDetailsHash,signerId:row.signerId};
    },
    async getFullSheetAsset({id,user,ownerSessionToken="",oversightRole=null,asset="compiled"}) {
      const record=await getRecord(id);
      const verifiedEmail=user?.emailVerified===true?clean(user?.email).toLowerCase():"";
      const assignedSigner=(record.signers||[]).some(row=>
        (Boolean(user?.uid)&&String(row.uid||"")===String(user.uid))||
        (Boolean(verifiedEmail)&&clean(row.email).toLowerCase()===verifiedEmail)
      );
      const requester=String(user?.uid||"")===String(record.requesterUid)||String(user?.uid||"")===String(record.documentOwnerUid);
      if(assignedSigner&&!requester)throw fail("Assigned signers cannot retrieve the original source or requester-compiled full payment sheet.",403,"PAYMENT_SHEET_SIGNER_FULL_DOCUMENT_FORBIDDEN");
      const owner=await ownerSessionValid(record,ownerSessionToken,user);
      const oversight=["Executive Director","Director Internal Oversight"].includes(String(oversightRole||""));
      if(!requester&&!owner&&!oversight)throw fail("Full payment-sheet access is restricted to the requester, document owner, Executive Director and Director Internal Oversight.",403,"PAYMENT_SHEET_FULL_ACCESS_FORBIDDEN");
      const source=asset==="source",storageId=source?record.originalStorageId:(record.compiledSheetStorageId||record.originalStorageId);
      const bytes=await privateGet(storageId),hash=source?record.originalHash:(record.compiledSheetHash||record.originalHash);
      if(await sha256Hex(bytes)!==String(hash||""))throw fail("The requester payment-sheet PDF failed its integrity check.",409,"PAYMENT_SHEET_COMPILED_HASH_MISMATCH");
      await appendReadAudit(record,{event:source?"PAYMENT_SOURCE_PDF_READ":"PAYMENT_FULL_SHEET_PDF_READ",actorOffice:oversight?oversightRole:"Document Owner",actorUid:user?.uid,capacity:oversight?oversightRole:"DOCUMENT_OWNER"});
      return {bytes,hash,originalHash:record.originalHash,compiled:!source,updatedAt:record.compiledSheetUpdatedAt||null};
    },
    async oversightOverview({id,user,oversightRole}) {
      if(!["Executive Director","Director Internal Oversight"].includes(String(oversightRole||"")))throw fail("Executive Director or Director Internal Oversight authority is required.",403,"PAYMENT_SHEET_OVERSIGHT_FORBIDDEN");
      const record=await getRecord(id);
      await appendReadAudit(record,{event:"PAYMENT_FULL_SHEET_OVERSIGHT_READ",actorOffice:oversightRole,actorUid:user?.uid,capacity:oversightRole});
      return {ok:true,id:record.id,title:record.title,period:record.period,status:record.status,role:oversightRole,rows:record.signers.map(row=>({signerId:row.signerId,signerName:row.signerName,status:row.status,paymentMethod:METHODS.has(clean(row.paymentMethod).toLowerCase())?clean(row.paymentMethod).toLowerCase():null,methodAssignmentAvailable:row.status==="PENDING"&&!clean(row.paymentMethod)&&!row.particularsCiphertext,signedAt:row.signedAt||null,paidAt:row.paidAt||null})),comments:(record.audit||[]).filter(event=>event.event==="PAYMENT_DIO_COMMENT_ADDED").map(event=>({actorUid:event.actorUid,at:event.at,comment:event.comment}))};
    },
    async appendOversightComment({id,actor,oversightRole,comment}) {
      if(String(oversightRole||"")!=="Director Internal Oversight")throw fail("Only the Director of Internal Oversight may append oversight comments.",403,"PAYMENT_SHEET_COMMENT_FORBIDDEN");
      const value=clean(comment);
      if(!value||value.length>2000)throw fail("Oversight comments must contain between 1 and 2,000 characters.",422,"PAYMENT_SHEET_COMMENT_INVALID");
      const record=await getRecord(id),at=now().toISOString();
      await appendAudit(record,{event:"PAYMENT_DIO_COMMENT_ADDED",actorUid:String(actor?.uid||""),actorRole:"Director Internal Oversight",at,comment:value});
      await saveRecord(record);
      return {ok:true,at,comment:value,appendOnly:true};
    },
    async cleanupTrial({id,actor}) {
      const record=await getRecord(id);
      if(await actualDataGateOpen())throw fail("TRIAL cleanup is blocked while the Gateway actual-data gate is open.",403,"PAYMENT_SHEET_TRIAL_CLEANUP_ACTUAL_GATE_OPEN");
      if(record.recordOrigin!=="TRIAL"||record.environment!=="TRIAL"||record.trialData!==true||record.fixture!==true||!String(record.fixtureRunId||""))throw fail("Only fully marked TRIAL fixtures may be cleaned by this route.",403,"PAYMENT_SHEET_TRIAL_CLEANUP_FORBIDDEN");
      if(String(actor?.uid||"")!==String(record.requesterUid||"")||String(actor?.uid||"")!==String(record.documentOwnerUid||""))throw fail("Only the authenticated document owner may clean this TRIAL record.",403,"PAYMENT_SHEET_TRIAL_CLEANUP_OWNER_REQUIRED");
      await meta.create("paymentSheets_audit",crypto.randomUUID(),{paymentSheetId:record.id,...provenanceFields(record),event:"PAYMENT_SHEET_TRIAL_CLEANUP_REQUESTED",actorOffice:"Document Owner",actorUid:String(actor.uid),capacity:"DOCUMENT_OWNER",at:now().toISOString()});
      const storageIds=new Set([record.originalStorageId,record.compiledSheetStorageId,...(record.signerCopies||[]).map(item=>item.storageId),...(record.signers||[]).flatMap(row=>[row.signedStorageId,row.signatureStorageId,row.requesterPaymentDetailsStorageId,...(row.signatureHistory||[]).flatMap(item=>[item.signedStorageId,item.signatureStorageId,item.requesterPaymentDetailsStorageId])])].filter(Boolean));
      if(storageIds.size&&typeof storage.delete!=="function")throw fail("TRIAL storage cleanup is unavailable; payment-sheet metadata has been preserved.",503,"PAYMENT_SHEET_TRIAL_CLEANUP_STORAGE_UNAVAILABLE");
      for(const storageId of storageIds)await storage.delete(storageId);
      if(typeof meta.delete!=="function")throw fail("TRIAL record metadata deletion is unavailable; record remains for owner cleanup.",503,"PAYMENT_SHEET_TRIAL_CLEANUP_UNAVAILABLE");
      await meta.delete("paymentSheets",id);
      await meta.create("paymentSheets_audit",crypto.randomUUID(),{paymentSheetId:record.id,...provenanceFields(record),event:"PAYMENT_SHEET_TRIAL_CLEANED",actorOffice:"Document Owner",actorUid:String(actor.uid),capacity:"DOCUMENT_OWNER",at:now().toISOString()});
      return {ok:true,id,status:"TRIAL_CLEANED",deletedStorageObjects:storageIds.size,auditRetained:true};
    },
    async authorisationOverview({id,actor,appUrl,sendLink}) {
      const record=await getRecord(id);
      const authoriser=await refreshAuthoriser(record,{appUrl,sendLink});
      const current=await revalidateCurrentAuthoriser(record,actor);
      if(String(current.uid)!==String(authoriser.uid))throw fail("The currently assigned AUTHORISER changed; refresh the assignment before deciding.",409,"PAYMENT_SHEET_AUTHORISER_CHANGED");
      await appendReadAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_READ",actorOffice:authoriser.authorityRole,actorUid:actor?.uid,capacity:"AUTHORISER"});
      const rows=[];
      for(const row of record.signers||[]){
        const particulars=row.particularsCiphertext?await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}):{};
        rows.push({signerId:row.signerId,signerName:row.signerName,email:row.email,status:row.status,workflowStatus:row.workflowStatus||row.status,authorisationStatus:row.authorisationStatus||"PENDING",signedAt:row.signedAt||null,amount:row.amount,currency:row.currency,dailyAmount:row.dailyAmount,days:row.days,paymentMethod:row.paymentMethod,particulars,confirmed:row.confirmed===true,flagged:row.flagged===true,mobileNumberVerified:row.mobileNumberVerified===true,authorisedAt:row.authorisedAt||null,authorisedByName:row.authorisedByName||null,rejectionReason:row.rejectionReason||null});
      }
      return {ok:true,id,title:record.title,period:record.period,status:record.status,authoriser:{uid:authoriser.uid,displayName:authoriser.displayName,authorityRole:authoriser.authorityRole,delegated:authoriser.delegated},rows};
    },
    async decideAuthorisation({id,signerId,actor,decision,rejectionReason,appUrl,sendLink}) {
      const record=await getRecord(id);
      const authoriser=await refreshAuthoriser(record,{appUrl,sendLink});
      const current=await revalidateCurrentAuthoriser(record,actor);
      if(String(current.uid)!==String(authoriser.uid))throw fail("The currently assigned AUTHORISER changed; refresh the assignment before deciding.",409,"PAYMENT_SHEET_AUTHORISER_CHANGED");
      const row=record.signers.find(item=>String(item.signerId)===String(signerId));
      if(!row)throw fail("Payment signer row not found.",404,"PAYMENT_SHEET_SIGNER_NOT_FOUND");
      if(row.uid&&String(row.uid)===String(actor?.uid||""))throw fail("A payee cannot authorise or reject their own payment row.",403,"PAYMENT_SHEET_SIGNER_SELF_AUTHORISATION");
      const choice=String(decision||"").trim().toUpperCase(),reason=String(rejectionReason||"").trim();
      if(!["AUTHORISED","REJECTED"].includes(choice))throw fail("Select AUTHORISED or REJECTED.",422,"PAYMENT_SHEET_AUTHORISATION_DECISION_INVALID");
      const existing=String(row.authorisationStatus||"PENDING");
      if(existing!=="PENDING"){
        if(existing===choice&&choice==="AUTHORISED")return {ok:true,idempotent:true,authorisationStatus:choice,authorisedAt:row.authorisedAt};
        if(existing===choice&&choice==="REJECTED"&&reason===String(row.rejectionReason||""))return {ok:true,idempotent:true,authorisationStatus:choice,rejectedAt:row.rejectedAt};
        throw fail("A payment-row decision is final. Create a corrected payment sheet for a new decision.",409,"PAYMENT_SHEET_AUTHORISATION_FINAL");
      }
      if(String(row.status)!=="SIGNED"||row.confirmed!==true)throw fail("A payment row must be signed and confirmed before authorisation or rejection.",409,"PAYMENT_SHEET_SIGNING_INCOMPLETE");
      if(choice==="AUTHORISED"&&row.flagged===true)throw fail("A flagged payment row cannot be authorised for payment.",409,"PAYMENT_SHEET_FLAGGED_ROW");
      if(choice==="AUTHORISED"&&row.paymentMethod==="mobile_money"&&row.mobileNumberVerified!==true)throw fail("Mobile-money particulars must be verified before authorisation.",409,"PAYMENT_SHEET_MOBILE_VERIFICATION_REQUIRED");
      if(choice==="REJECTED"&&(reason.length<5||reason.length>1000))throw fail("A rejection reason between 5 and 1,000 characters is required.",422,"PAYMENT_SHEET_REJECTION_REASON_REQUIRED");
      const at=now().toISOString();
      row.authorisationStatus=choice;row.workflowStatus=choice;row.authorisedByUid=String(actor.uid);row.authorisedByName=String(current.displayName||actor.email||actor.uid);row.authorisedByRole=String(current.authorityRole||"");row.authoriserDelegated=current.delegated===true;row.authoriserDelegationId=current.delegationId||null;row.authoriserRuleVersion=current.ruleVersion||null;row.authorisedAt=choice==="AUTHORISED"?at:null;row.rejectedAt=choice==="REJECTED"?at:null;row.rejectionReason=choice==="REJECTED"?reason:"";
      record.authorisationStatus=record.signers.every(item=>["AUTHORISED","REJECTED"].includes(String(item.authorisationStatus||"PENDING")))?(record.signers.some(item=>item.authorisationStatus==="REJECTED")?"REJECTED":"AUTHORISED"):"PENDING_AUTHORISATION";
      await appendAudit(record,{event:choice==="AUTHORISED"?"PAYMENT_ROW_AUTHORISED":"PAYMENT_ROW_REJECTED",actorUid:String(actor.uid),authoriserUid:String(actor.uid),authorityRole:current.authorityRole,delegated:current.delegated===true,delegationId:current.delegationId||null,ruleVersion:current.ruleVersion||null,signerId:String(row.signerId),reason:choice==="REJECTED"?reason:null,at});
      await saveRecord(record);
      return {ok:true,authorisationStatus:choice,workflowStatus:row.workflowStatus,authorisedAt:row.authorisedAt,rejectedAt:row.rejectedAt,rejectionReason:row.rejectionReason};
    },
    async assignFinanceAttendant({id,actor,financeAttendantUid}) {
      const record=await getRecord(id);
      const isOwner=String(actor?.uid||"")===String(record.requesterUid||record.documentOwnerUid||"");
      const isEd=!isOwner&&await isPaymentSheetExecutiveDirector(actor);
      if(!isOwner&&!isEd)throw fail("Only the document owner or the verified Executive Director may assign the Finance attendant.",403,"PAYMENT_SHEET_FINANCE_ATTENDANT_ASSIGNMENT_FORBIDDEN");
      const attendant=await resolveCurrentFinanceAttendant(financeAttendantUid);
      const previous=String(record.financeAttendantUid||"");
      record.financeAttendantUid=attendant.uid;record.financeAttendant=attendant;
      record.financeAttendantAssignedByUid=String(actor.uid);record.financeAttendantAssignedAt=now().toISOString();
      await appendAudit(record,{event:"PAYMENT_SHEET_FINANCE_ATTENDANT_ASSIGNED",actorUid:String(actor.uid),assignedUid:attendant.uid,sourceCollection:attendant.sourceCollection,sourceRecordId:attendant.sourceRecordId,engagementType:attendant.engagementType,previousUid:previous||null,at:record.financeAttendantAssignedAt});
      await saveRecord(record);
      return {ok:true,financeAttendant:{uid:attendant.uid,displayName:attendant.displayName,sourceCollection:attendant.sourceCollection,engagementType:attendant.engagementType},assignedByUid:String(actor.uid)};
    },
    async requesterOverview({id,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid))throw fail("Only the authenticated payer may manage payment rows.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      await appendReadAudit(record,{event:"PAYMENT_FULL_SHEET_REQUESTER_READ",actorOffice:"Document Owner",actorUid:actor?.uid,capacity:"REQUESTER"});
      const rows=[];
      for(const row of record.signers){
        const particulars=row.particularsCiphertext?await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}):{};
        rows.push({signerId:row.signerId,signerName:row.signerName,status:row.status,workflowStatus:row.workflowStatus||row.status,authorisationStatus:row.authorisationStatus||"PENDING",authorisedAt:row.authorisedAt||null,authorisedByName:row.authorisedByName||null,rejectionReason:row.rejectionReason||null,signedAt:row.signedAt||null,requesterSignedDocumentAvailable:Boolean(row.signedStorageId&&["SIGNED","PAID"].includes(row.status)),requesterPaymentDetailsAvailable:Boolean(row.requesterPaymentDetailsStorageId&&["SIGNED","PAID"].includes(row.status)&&row.confirmed===true&&!row.flagged),amount:row.amount,currency:row.currency,paymentMethod:row.paymentMethod,particularsMode:row.particularsMode,particulars,mobileNumberVerified:row.mobileNumberVerified===true,mobileVerifiedAt:row.mobileVerifiedAt||null,paidAt:row.paidAt||null,paidByUid:row.paidByUid||null,flagged:row.flagged===true,confirmed:row.confirmed===true});
      }
      return {ok:true,id:record.id,title:record.title,period:record.period,status:record.status,authoriser:record.authoriser?{displayName:record.authoriser.displayName,authorityRole:record.authoriser.authorityRole,delegated:record.authoriser.delegated}:null,termsAcceptedAt:record.termsAcceptedAt||null,rows};
    },
    async setRequesterPaymentMethod({id,signerId,paymentMethod,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid||""))throw fail("Only the authenticated requester/payer may set a payee payment method.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      if(!record.ownerCollectionEmail||record.confidentialityDeclaration?.accepted!==true)throw fail("This payment-sheet record does not support structured requester method assignment.",403,"PAYMENT_SHEET_METHOD_ASSIGNMENT_UNAVAILABLE");
      const row=record.signers.find(item=>String(item.signerId)===String(signerId));
      if(!row)throw fail("The payee row was not found.",404,"PAYMENT_SHEET_SIGNER_NOT_FOUND");
      const method=clean(paymentMethod).toLowerCase();
      if(!METHODS.has(method))throw fail("The payer must select bank transfer or mobile money.",422,"PAYMENT_SHEET_PAYMENT_METHOD_INVALID");
      if(["SIGNED","PAID"].includes(String(row.status))||row.signedStorageId||row.signatureStorageId)throw fail("A signed or paid payee row cannot have its payment method changed.",409,"PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
      if(row.particularsCiphertext||Number(row.particularsVersion||0)>0)throw fail("The payee has already submitted receiving particulars. Do not change the method on this row; prepare a corrected payment sheet for a new signing record.",409,"PAYMENT_SHEET_PAYMENT_METHOD_PARTICULARS_EXIST");
      const existing=clean(row.paymentMethod).toLowerCase();
      if(existing){
        if(existing===method)return {ok:true,signerId:row.signerId,paymentMethod:existing,unchanged:true};
        throw fail("The payer-selected payment method is locked once assigned.",403,"PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
      }
      row.paymentMethod=method;
      record.paymentMethod=record.signers.every(item=>METHODS.has(clean(item.paymentMethod).toLowerCase()))?"requester_selected_per_payee":"requester_selection_pending";
      record.audit=Array.isArray(record.audit)?record.audit:[];
      await appendAudit(record,{event:"PAYMENT_SHEET_REQUESTER_METHOD_ASSIGNED",actorUid:String(actor.uid),signerId:String(row.signerId),paymentMethod:method,at:now().toISOString()});
      await saveRecord(record);
      return {ok:true,signerId:row.signerId,paymentMethod:method,allPayeeMethodsAssigned:record.paymentMethod==="requester_selected_per_payee"};
    },
    async ownerCollection({id,token,user}) {
      const record=await getRecord(id);
      if(record.ownerCollectionLinkStatus!=="SENT"||user?.emailVerified!==true||clean(user?.email).toLowerCase()!==String(record.ownerCollectionEmail||"").toLowerCase())throw fail("The owner collection link is unavailable to this verified account.",403,"PAYMENT_SHEET_OWNER_COLLECTION_FORBIDDEN");
      let sessionToken=String(token||"");
      const startingSession=!sessionToken;
      if(sessionToken){
        const valid=await sha256Hex(sessionToken)===String(record.ownerCollectionSessionHash||"")&&String(record.ownerCollectionSessionUid||"")===String(user.uid||"")&&Date.parse(String(record.ownerCollectionSessionExpiresAt||""))>now().getTime();
        if(!valid)throw fail("The owner collection session has expired. Reopen the emailed link and verify your email again.",401,"PAYMENT_SHEET_OWNER_SESSION_EXPIRED");
      }else{
        sessionToken=randomHex(32);
        record.ownerCollectionSessionHash=await sha256Hex(sessionToken);
        record.ownerCollectionSessionUid=String(user.uid);
        record.ownerCollectionSessionExpiresAt=new Date(now().getTime()+15*60*1000).toISOString();
      }
      if(startingSession){
        await appendAudit(record,{event:"PAYMENT_OWNER_COLLECTION_SESSION_STARTED",actorUid:String(user.uid),at:now().toISOString()});
        await saveRecord(record);
      }
      await appendReadAudit(record,{event:"PAYMENT_FULL_SHEET_OWNER_COLLECTION_READ",actorOffice:"Document Owner",actorUid:user?.uid,capacity:"DOCUMENT_OWNER"});
      return {ok:true,id,title:record.title,period:record.period,status:record.status,sessionToken,sessionExpiresAt:record.ownerCollectionSessionExpiresAt,sourceHash:record.originalHash,compiledSheetHash:record.compiledSheetHash||record.originalHash,compiledUpdatedAt:record.compiledSheetUpdatedAt||null,rows:record.signers.map(row=>({signerId:row.signerId,signerName:row.signerName,status:row.status,workflowStatus:row.workflowStatus||row.status,authorisationStatus:row.authorisationStatus||"PENDING",rejectionReason:row.rejectionReason||null,signedAt:row.signedAt||null,paidAt:row.paidAt||null}))};
    },
    async createStructured({input,requester}) {
      if(!requester?.uid||String(requester.uid)!==String(input?.requesterUid))throw fail("Requester identity mismatch.",403);
      if(input?.documentType!=="PAYMENT_SHEET")throw fail("Payment-sheet workflow must be explicitly selected.",422,"PAYMENT_SHEET_TYPE_REQUIRED");
      const declaration=input?.confidentialityDeclaration,requiredDeclarationText="I confirm that this is an authorised confidential payment sheet. Each signer will receive only their own row and the shared payment-sheet terms.";
      if(declaration?.accepted!==true||declaration.version!=="IRPA-PAYMENT-SHEET-CONFIDENTIALITY-1.0"||declaration.text!==requiredDeclarationText||String(declaration.actorUid||"")!==String(requester.uid)||!Number.isFinite(Date.parse(String(declaration.acceptedAt||""))))throw fail("The authenticated requester must accept the confidential Payment Sheet declaration before creation.",422,"PAYMENT_SHEET_DECLARATION_REQUIRED");
      const declarationRecord={accepted:true,version:declaration.version,text:requiredDeclarationText,acceptedAt:now().toISOString(),actorUid:String(requester.uid)};
      const authoriser=await selectCurrentAuthoriser(requester.uid);
      const financeAttendant=await resolveCurrentFinanceAttendant(input.financeAttendantUid);
      const title=clean(input.title),period=clean(input.period),ownerEmail=clean(input.ownerCollectionEmail).toLowerCase(),ownerEmailConfirmation=clean(input.ownerCollectionEmailConfirmation).toLowerCase();
      if(!["TRIAL","ACTUAL"].includes(String(input.dataMode||"")))throw fail("Select TRIAL or ACTUAL data mode explicitly.",422,"PAYMENT_SHEET_DATA_MODE_REQUIRED");
      const actualOpen=await actualDataGateOpen();
      if(input.dataMode==="ACTUAL"&&(input.actualDataConfirmed!==true||!actualOpen))throw fail("ACTUAL payment-sheet creation is blocked because the explicit confirmation or Gateway ACTUAL-data gate is not satisfied.",403,"PAYMENT_SHEET_ACTUAL_DATA_GATE_CLOSED");
      if(!title||title.length>180||!period||period.length>120)throw fail("A title and payment period are required.",422,"PAYMENT_SHEET_HEADER_REQUIRED");
      if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(ownerEmail)||ownerEmail.length>254)throw fail("A valid owner collection email is required.",422,"PAYMENT_SHEET_OWNER_EMAIL_REQUIRED");
      if(ownerEmailConfirmation!==ownerEmail)throw fail("Confirm the owner collection email before creating and sending the payment sheet.",422,"PAYMENT_SHEET_OWNER_EMAIL_CONFIRMATION_REQUIRED");
      if(!Array.isArray(input.signers)||input.signers.length<1||input.signers.length>10)throw fail("Enter between one and ten payment signers.",422,"PAYMENT_SHEET_SIGNERS_REQUIRED");
      const currency=clean(input.currency||"TZS").toUpperCase();
      if(currency!=="TZS")throw fail("This Payment Sheet is fixed to TZS; one currency is allowed per sheet.",422,"PAYMENT_SHEET_CURRENCY_INVALID");
      const seen=new Set();
      const signers=input.signers.map((item,index)=>{
        const email=clean(item.email).toLowerCase(),days=Number(item.days),paymentMethod=clean(item.paymentMethod).toLowerCase();
        let dailyAmountMinorUnits=Number(item.dailyAmountMinorUnits);
        if(item.dailyAmountMinorUnits===undefined){
          const match=String(item.dailyAmount??"").trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
          dailyAmountMinorUnits=match?Number(match[1])*100+Number((match[2]||"").padEnd(2,"0")):NaN;
        }
        if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)||email.length>254||seen.has(email))throw fail("Each signer must have a unique valid email address.",422,"PAYMENT_SHEET_SIGNER_EMAIL_INVALID");
        if(!METHODS.has(paymentMethod))throw fail("The requester must select bank transfer or mobile money for every payee.",422,"PAYMENT_SHEET_PAYMENT_METHOD_INVALID");
        if(!Number.isSafeInteger(dailyAmountMinorUnits)||dailyAmountMinorUnits<=0||dailyAmountMinorUnits>100000000000||!Number.isInteger(days)||days<1||days>3660)throw fail("Each signer needs a positive daily amount in TZS minor units and a whole number of days.",422,"PAYMENT_SHEET_AMOUNT_INVALID");
        seen.add(email);
        const amountMinorUnits=BigInt(dailyAmountMinorUnits)*BigInt(days);
        if(amountMinorUnits>1000000000000000n)throw fail("Calculated signer total is outside the allowed range.",422,"PAYMENT_SHEET_AMOUNT_INVALID");
        const dailyAmount=dailyAmountMinorUnits/100,amount=Number(amountMinorUnits)/100;
        return {signerId:"row-"+randomHex(12),email,signerName:email,dailyAmount,dailyAmountMinorUnits,days,amount,amountMinorUnits:String(amountMinorUnits),currency,paymentMethod,particularsMode:"signer",status:"PENDING",workflowStatus:"PENDING",authorisationStatus:"PENDING",rejectionReason:"",invitationStatus:"NOT_SENT",confirmed:false,flagged:false,particularsCiphertext:null,particularsVersion:0,signatureField:{page:1,x:44,y:24+index*5.8,width:23,height:4},nameField:{page:1,x:19,y:26+index*5.8,width:28,height:4},dateField:{page:1,x:58,y:26+index*5.8,width:12,height:4}};
      });
      const totalAmountMinorUnits=signers.reduce((sum,row)=>sum+BigInt(row.amountMinorUnits),0n);
      if(totalAmountMinorUnits>1000000000000000n)throw fail("Calculated payment-sheet total is outside the allowed range.",422,"PAYMENT_SHEET_AMOUNT_INVALID");
      const totalAmount=Number(totalAmountMinorUnits)/100;
      const pdf=await PDFDocument.create({updateMetadata:false}),page=pdf.addPage([612,792]),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
      const drawHeader=(target,targetFont,targetBold)=>{target.drawText(title,{x:42,y:744,size:18,font:targetBold});target.drawText("Period: "+period,{x:42,y:718,size:11,font:targetFont});target.drawText("Payment method selected by requester for each payee",{x:42,y:700,size:10,font:targetFont});target.drawText("S/N   Signer email   Daily amount   Days   Total (TZS)",{x:42,y:668,size:9,font:targetBold});target.drawText("Confidential payment declaration: the signer may complete only their own payment particulars and signature.",{x:42,y:642,size:8,font:targetFont});};
      drawHeader(page,font,bold);
      for(let index=0;index<signers.length;index++){
        const row=signers[index],y=604-index*46;
        page.drawText(String(index+1),{x:42,y,size:9,font});
        page.drawText(row.email.slice(0,42),{x:75,y,size:9,font});
        page.drawText(row.dailyAmount.toFixed(2),{x:300,y,size:9,font});
        page.drawText(String(row.days),{x:390,y,size:9,font});
        page.drawText(row.amount.toFixed(2),{x:445,y,size:9,font});
        page.drawText("Method: "+(row.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer"),{x:75,y:y-16,size:8,font});
        page.drawText("Name: ____________________    Signature: ____________________    Date: __________",{x:75,y:y-32,size:8,font});
      }
      const original=new Uint8Array(await pdf.save({useObjectStreams:false,addDefaultPage:false,updateMetadata:false}));
      const originalHash=await sha256Hex(original),id="PAY-"+crypto.randomUUID(),stored=[];
      try{
        const originalStorageId=await privatePut("payment-sheets/"+id+"/requester-original.pdf",original);stored.push(originalStorageId);
        const signerCopies=[];
        for(let index=0;index<signers.length;index++){
          const row=signers[index],copyPdf=await PDFDocument.create({updateMetadata:false}),copyPage=copyPdf.addPage([612,792]),copyFont=await copyPdf.embedFont(StandardFonts.Helvetica),copyBold=await copyPdf.embedFont(StandardFonts.HelveticaBold);
          drawHeader(copyPage,copyFont,copyBold);
          const y=604-index*46;
          copyPage.drawText(String(index+1),{x:42,y,size:9,font:copyFont});
          copyPage.drawText(row.email.slice(0,42),{x:75,y,size:9,font:copyFont});
          copyPage.drawText(row.dailyAmount.toFixed(2),{x:300,y,size:9,font:copyFont});
          copyPage.drawText(String(row.days),{x:390,y,size:9,font:copyFont});
          copyPage.drawText(row.amount.toFixed(2),{x:445,y,size:9,font:copyFont});
          copyPage.drawText("Method: "+(row.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer"),{x:75,y:y-16,size:8,font:copyFont});
          copyPage.drawText("Name: ____________________    Signature: ____________________    Date: __________",{x:75,y:y-32,size:8,font:copyFont});
          const bytes=new Uint8Array(await copyPdf.save({useObjectStreams:false,addDefaultPage:false,updateMetadata:false}));
          const copyHash=await sha256Hex(bytes),storageId=await privatePut("payment-sheets/"+id+"/signers/"+row.signerId+"/private.pdf",bytes);stored.push(storageId);
          signerCopies.push({signerId:row.signerId,storageId,copyHash,originalHash,pageCount:1});
        }
        const record={id,documentType:"PAYMENT_SHEET",...resolvePaymentSheetRecordProvenance({input:{...input,documentType:"PAYMENT_SHEET"},id,actualDataGateOpen:actualOpen}),confidentialityLevel:"L2",confidentialityDeclaration:declarationRecord,title,period,ownerCollectionEmail:ownerEmail,requesterUid:String(requester.uid),documentOwnerUid:String(requester.uid),requesterEmail:clean(requester.email).toLowerCase(),financeAttendantUid:financeAttendant.uid,financeAttendant:financeAttendant,financeAttendantAssignedByUid:String(requester.uid),financeAttendantAssignedAt:now().toISOString(),authoriser,authoriserAssignedAt:now().toISOString(),authoriserNotificationStatus:"NOT_SENT",authorisationStatus:"PENDING",paymentMethod:"requester_selected_per_payee",currency,totalAmount,totalAmountMinorUnits:String(totalAmountMinorUnits),originalHash,originalStorageId,sharedRegions:[],totalsRevealed:false,signingMode:"PARALLEL",status:"PREPARED",termsVersion:null,termsAcceptedAt:null,termsAcceptedByUid:null,createdAt:now().toISOString(),signers,signerCopies,audit:[{event:"PAYMENT_SHEET_CONFIDENTIALITY_DECLARATION_ACCEPTED",actorUid:String(requester.uid),at:declarationRecord.acceptedAt,version:declarationRecord.version},{event:"PAYMENT_SHEET_CREATED_FROM_STRUCTURED_ENTRIES",actorUid:String(requester.uid),at:now().toISOString(),originalHash,signerCount:signers.length}]};
        await meta.create("paymentSheets",id,record);
        return {ok:true,id,status:record.status,totalAmount,totalAmountMinorUnits:String(totalAmountMinorUnits),paymentMethod:"requester_selected_per_payee",currency,originalHash,authoriser:{displayName:authoriser.displayName,authorityRole:authoriser.authorityRole},financeAttendant:{uid:financeAttendant.uid,displayName:financeAttendant.displayName,sourceCollection:financeAttendant.sourceCollection,engagementType:financeAttendant.engagementType},signers:signers.map(row=>({signerId:row.signerId,email:row.email,dailyAmount:row.dailyAmount,dailyAmountMinorUnits:row.dailyAmountMinorUnits,days:row.days,total:row.amount,amountMinorUnits:row.amountMinorUnits,currency:row.currency,paymentMethod:row.paymentMethod,copyHash:signerCopies.find(copy=>copy.signerId===row.signerId).copyHash}))};
      }catch(error){for(const storageId of stored)await storage.delete?.(storageId).catch?.(()=>{});throw error;}
    },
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
        id,documentType:"PAYMENT_SHEET",...resolvePaymentSheetRecordProvenance({input,id,actualDataGateOpen:await actualDataGateOpen()}),confidentialityLevel:"L2",designatedFinanceOffice:String(clean(input.designatedFinanceOffice)||"Finance"),title:config.title,period:config.period,
        requesterUid:requester.uid,documentOwnerUid:String(documentOwnerUid),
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
    async prepareFromRequesterPngPages({input,sourceBytes,requester,preparedPages}) {
      if(!requester?.uid||String(requester.uid)!==String(input?.requesterUid))throw fail("Requester identity mismatch.",403);
      if(String(input?.documentOwnerUid||"")!==String(requester.uid))throw fail("Only the authenticated document owner may prepare this payment sheet.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      const config=validatePreparedPaymentInput(input),original=new Uint8Array(sourceBytes||[]);
      if(!original.length)throw fail("The original source PDF is unavailable.",422);
      if(original.length>10*1024*1024)throw fail("The original source PDF exceeds the 10 MB limit.",413,"PAYMENT_SHEET_SOURCE_TOO_LARGE");
      let sourcePdf;
      try{sourcePdf=await PDFDocument.load(original,{updateMetadata:false});}catch{throw fail("The original source is not a valid PDF.",422,"PAYMENT_SHEET_SOURCE_INVALID");}
      const originalHash=await sha256Hex(original),sourcePages=sourcePdf.getPages(),pageCount=sourcePages.length;
      if(pageCount<1||pageCount>20)throw fail("Source PDF page count exceeds the 20-page preparation limit.",422,"PAYMENT_SHEET_SOURCE_PAGE_COUNT");
      if(!Array.isArray(preparedPages)||preparedPages.length!==config.signers.length*pageCount)throw fail("Every signer must supply one PNG image for every source page.",422,"PAYMENT_SHEET_SIGNER_PAGE_MISSING");
      const byPage=new Map();
      for(const item of preparedPages){
        const signerId=String(item?.signerId||""),pageNumber=Number(item?.pageNumber),key=signerId+":"+pageNumber;
        if(!signerId||!Number.isInteger(pageNumber)||pageNumber<1||pageNumber>pageCount||byPage.has(key))throw fail("Duplicate or invalid signer page identity.",422,"PAYMENT_SHEET_SIGNER_PAGE_DUPLICATE");
        const bytes=item?.bytes instanceof Uint8Array?item.bytes:new Uint8Array(item?.bytes||[]);
        if(!bytes.length||bytes.length>8*1024*1024)throw fail("Each signer PNG page must be no larger than 8 MB.",413,"PAYMENT_SHEET_PNG_TOO_LARGE");
        byPage.set(key,{signerId,pageNumber,bytes});
      }
      const expectedKeys=new Set(config.signers.flatMap(signer=>Array.from({length:pageCount},(_,index)=>String(signer.signerId)+":"+(index+1))));
      if(byPage.size!==expectedKeys.size||[...byPage.keys()].some(key=>!expectedKeys.has(key)))throw fail("Signer PNG page set does not exactly match the declared signers and source pages.",422,"PAYMENT_SHEET_SIGNER_PAGE_MISSING");
      let totalPixels=0;
      const validated=[];
      for(const signer of config.signers){
        const pngPages=[];
        const pageSizes=[];
        for(let pageNumber=1;pageNumber<=pageCount;pageNumber++){
          const supplied=byPage.get(String(signer.signerId)+":"+pageNumber),size=expectedPaymentPagePixels(sourcePages[pageNumber-1]);
          const allowedRegions=[...config.sharedRegions,signer.rowRegion,signer.signatureField];
          const checked=await decodeAndValidateMaskedPaymentPng(supplied.bytes,{expectedWidth:size.width,expectedHeight:size.height,pageNumber,allowedRegions});
          totalPixels+=checked.width*checked.height;
          if(totalPixels>12000000)throw fail("All signer PNG pages exceed the aggregate decoded-pixel limit.",413,"PAYMENT_SHEET_TOTAL_PIXELS_TOO_LARGE");
          pngPages.push({bytes:supplied.bytes});
          pageSizes.push(size);
          checked.rgba=null;
        }
        const copyBytes=await createPaymentPdfFromPngPages(pngPages,pageSizes);
        if(copyBytes.length>15*1024*1024)throw fail("Gateway-generated signer PDF exceeds the 15 MB limit.",413,"PAYMENT_SHEET_COPY_TOO_LARGE");
        await assertSanitizedRasterPaymentPdf(copyBytes);
        const copyHash=await sha256Hex(copyBytes);
        if(copyHash===originalHash)throw fail("Signer copy is identical to the original source.",422,"PAYMENT_SHEET_COPY_EQUALS_ORIGINAL");
        validated.push({signer,bytes:copyBytes,copyHash,pageCount});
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
          id,documentType:"PAYMENT_SHEET",...resolvePaymentSheetRecordProvenance({input,id,actualDataGateOpen:await actualDataGateOpen()}),confidentialityLevel:"L2",designatedFinanceOffice:String(clean(input.designatedFinanceOffice)||"Finance"),title:config.title,period:config.period,ownerCollectionEmail:config.ownerCollectionEmail,
          requesterUid:String(requester.uid),documentOwnerUid:String(input.documentOwnerUid),
          originalHash,originalStorageId,sharedRegions:config.sharedRegions,
          totalsRevealed:config.sharedRegions.some(region=>region.category==="totals"),signingMode:"PARALLEL",status:"PREPARED",
          termsVersion:null,termsAcceptedAt:null,termsAcceptedByUid:null,
          createdAt:now().toISOString(),
          signers:config.signers.map(signer=>({
            signerId:String(signer.signerId),signerName:String(signer.signerName||"").slice(0,120),
            email:String(signer.email).trim().toLowerCase(),uid:null,
            rowRegion:signer.rowRegion,signatureField:signer.signatureField,
            amount:signer.amount,currency:signer.currency,paymentMethod:signer.paymentMethod,particularsMode:signer.particularsMode,
            mobileNumberVerified:false,mobileVerifiedByUid:null,mobileVerifiedAt:null,particularsCiphertext:null,particularsVersion:0,
            status:"PENDING",invitationStatus:"NOT_SENT",confirmed:false,flagged:false,paidAt:null,paidByUid:null,paymentIdempotencyKey:null
          })),
          signerCopies,
          audit:[{event:"PAYMENT_SHEET_PREPARED_FROM_GATEWAY_VALIDATED_PNG",actorUid:String(requester.uid),at:now().toISOString(),originalHash,copyHashes:signerCopies.map(copy=>({signerId:copy.signerId,copyHash:copy.copyHash,pageCount:copy.pageCount}))}]
        };
        await meta.create("paymentSheets",id,record);
        return {id,status:"PREPARED",originalHash,signers:signerCopies.map(copy=>({signerId:copy.signerId,copyHash:copy.copyHash,pageCount:copy.pageCount}))};
      }catch(error){
        for(const storageId of stored)await storage.delete?.(storageId).catch?.(()=>{});
        throw error;
      }
    },
    async prepareFromRequesterPngArtifacts({input,sourceBytes,requester,preparedCopies,loadCopy}) {
      if(!requester?.uid||String(requester.uid)!==String(input?.requesterUid))throw fail("Requester identity mismatch.",403);
      if(String(input?.documentOwnerUid||"")!==String(requester.uid))throw fail("Only the authenticated document owner may prepare this payment sheet.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      const config=validatePreparedPaymentInput(input),original=new Uint8Array(sourceBytes||[]);
      if(!original.length)throw fail("The original source PDF is unavailable.",422,"PAYMENT_SHEET_SOURCE_INVALID");
      if(original.length>10*1024*1024)throw fail("The original source PDF exceeds the 10 MB limit.",413,"PAYMENT_SHEET_SOURCE_TOO_LARGE");
      let sourcePdf;
      try{sourcePdf=await PDFDocument.load(original,{updateMetadata:false});}catch{throw fail("The original source is not a valid PDF.",422,"PAYMENT_SHEET_SOURCE_INVALID");}
      const pageCount=sourcePdf.getPageCount();
      if(pageCount<1||pageCount>20)throw fail("Source PDF page count exceeds the 20-page preparation limit.",422,"PAYMENT_SHEET_SOURCE_PAGE_COUNT");
      if(!Array.isArray(preparedCopies)||preparedCopies.length!==config.signers.length||typeof loadCopy!=="function")throw fail("The isolated payment processor did not return one prepared PDF per signer.",503,"PAYMENT_SHEET_PROCESSOR_INVALID");
      const bySigner=new Map();
      for(const item of preparedCopies){
        const signerId=String(item?.signerId||"");
        if(!signerId||bySigner.has(signerId)||! /^[a-f0-9]{64}$/i.test(String(item?.copyHash||""))||Number(item?.pageCount)!==pageCount||!Number.isInteger(Number(item?.byteLength))||Number(item.byteLength)<1||Number(item.byteLength)>15*1024*1024||!Number.isInteger(Number(item?.chunkCount))||Number(item.chunkCount)<1)throw fail("The isolated payment processor returned invalid signer-copy metadata.",503,"PAYMENT_SHEET_PROCESSOR_INVALID");
        bySigner.set(signerId,item);
      }
      if(config.signers.some(signer=>!bySigner.has(String(signer.signerId))))throw fail("The isolated payment processor omitted a signer copy.",503,"PAYMENT_SHEET_PROCESSOR_INVALID");
      const originalHash=await sha256Hex(original),id="PAY-"+crypto.randomUUID(),stored=[];
      try{
        const originalStorageId=await privatePut("payment-sheets/"+id+"/requester-original.pdf",original);
        stored.push(originalStorageId);
        const signerCopies=[];
        for(const signer of config.signers){
          const artifact=bySigner.get(String(signer.signerId));
          const bytes=new Uint8Array(await loadCopy(String(signer.signerId),artifact));
          if(bytes.length!==Number(artifact.byteLength)||await sha256Hex(bytes)!==String(artifact.copyHash).toLowerCase()||String(artifact.copyHash).toLowerCase()===originalHash)throw fail("Gateway-generated signer PDF integrity verification failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
          let pdf;
          try{pdf=await PDFDocument.load(bytes,{updateMetadata:false});}catch{throw fail("Gateway-generated signer PDF is invalid.",422,"PAYMENT_SHEET_COPY_INVALID");}
          if(pdf.getPageCount()!==pageCount)throw fail("Gateway-generated signer PDF page count does not match the original.",422,"PAYMENT_SHEET_COPY_PAGE_COUNT");
          await assertSanitizedRasterPaymentPdf(bytes);
          const storageId=await privatePut("payment-sheets/"+id+"/signers/"+signer.signerId+"/masked.pdf",bytes);
          stored.push(storageId);
          signerCopies.push({signerId:String(signer.signerId),storageId,copyHash:String(artifact.copyHash).toLowerCase(),originalHash,pageCount});
        }
        const record={
          id,documentType:"PAYMENT_SHEET",...resolvePaymentSheetRecordProvenance({input,id,actualDataGateOpen:await actualDataGateOpen()}),confidentialityLevel:"L2",designatedFinanceOffice:String(clean(input.designatedFinanceOffice)||"Finance"),title:config.title,period:config.period,ownerCollectionEmail:config.ownerCollectionEmail,
          requesterUid:String(requester.uid),documentOwnerUid:String(input.documentOwnerUid),
          originalHash,originalStorageId,sharedRegions:config.sharedRegions,
          totalsRevealed:config.sharedRegions.some(region=>region.category==="totals"),signingMode:"PARALLEL",status:"PREPARED",
          termsVersion:null,termsAcceptedAt:null,termsAcceptedByUid:null,createdAt:now().toISOString(),
          signers:config.signers.map(signer=>({
            signerId:String(signer.signerId),signerName:String(signer.signerName||"").slice(0,120),
            email:String(signer.email).trim().toLowerCase(),uid:null,rowRegion:signer.rowRegion,signatureField:signer.signatureField,
            amount:signer.amount,currency:signer.currency,paymentMethod:signer.paymentMethod,particularsMode:signer.particularsMode,
            mobileNumberVerified:false,mobileVerifiedByUid:null,mobileVerifiedAt:null,particularsCiphertext:null,particularsVersion:0,
            status:"PENDING",invitationStatus:"NOT_SENT",confirmed:false,flagged:false,paidAt:null,paidByUid:null,paymentIdempotencyKey:null
          })),
          signerCopies,
          audit:[{event:"PAYMENT_SHEET_PREPARED_FROM_WORKERD_VALIDATED_PNG",actorUid:String(requester.uid),at:now().toISOString(),originalHash,copyHashes:signerCopies.map(copy=>({signerId:copy.signerId,copyHash:copy.copyHash,pageCount:copy.pageCount}))}]
        };
        await meta.create("paymentSheets",id,record);
        return {id,status:"PREPARED",originalHash,signers:signerCopies.map(copy=>({signerId:copy.signerId,copyHash:copy.copyHash,pageCount:copy.pageCount}))};
      }catch(error){
        for(const storageId of stored)await storage.delete?.(storageId).catch?.(()=>{});
        throw error;
      }
    },
    async getRequesterPreview({id,signerId,user}) {
      const record=await getRecord(id);
      if(String(user?.uid||"")!==String(record.requesterUid)||record.status!=="PREPARED")throw fail("Requester preview is restricted to the authenticated requester before invitation.",403,"PAYMENT_SHEET_PREVIEW_FORBIDDEN");
      const row=record.signers.find(item=>item.signerId===String(signerId));
      const asset=record.signerCopies.find(item=>item.signerId===String(signerId));
      if(!row||!asset||row.invitationStatus!=="NOT_SENT"||asset.originalHash!==record.originalHash)throw fail("Prepared signer preview is unavailable.",403,"PAYMENT_SHEET_PREVIEW_FORBIDDEN");
      const bytes=await privateGet(asset.storageId);
      if(await sha256Hex(bytes)!==asset.copyHash)throw fail("Prepared signer PDF integrity check failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
      return {bytes,hash:asset.copyHash,originalHash:asset.originalHash};
    },
    async getSignerCopy({id,signerId,user}) {
      const record=await getRecord(id);
      const row=record.signers.find(item=>item.signerId===String(signerId));
      if(!row||row.invitationStatus!=="SENT"||["SIGNED","PAID"].includes(String(row.status)))throw fail("This signer copy is not available to this account after signing.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      if(user?.emailVerified!==true||clean(user?.email).toLowerCase()!==String(row.email||"").toLowerCase())throw fail("This signer copy is not available to this account.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      if(row.uid&&String(row.uid)!==String(user?.uid||""))throw fail("This signer copy is not available to this account.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      if(!row.uid){row.uid=String(user.uid);record.audit.push({event:"PAYMENT_SHEET_SIGNER_IDENTITY_BOUND",actorUid:String(user.uid),signerId:row.signerId,at:now().toISOString()});await saveRecord(record);}
      const asset=record.signerCopies.find(item=>item.signerId===row.signerId);
      if(!asset||asset.originalHash!==record.originalHash)throw fail("Signer-copy source hash binding failed.",409,"PAYMENT_SHEET_HASH_BINDING_FAILED");
      const bytes=await privateGet(asset.storageId);
      if(await sha256Hex(bytes)!==asset.copyHash)throw fail("Signer-copy integrity check failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
      return {bytes,hash:asset.copyHash};
    },
    async saveParticulars({id,signerId,particulars,actor,sendSignerNotice,appUrl}) {
      const record=await getRecord(id),index=record.signers.findIndex(row=>row.signerId===String(signerId));
      if(index<0)throw fail("Signer row not found.",404);
      const row=record.signers[index],isSigner=String(actor?.uid||"")===String(row.uid||"");
      if(!isSigner)throw fail("Only the assigned signer may provide their receiving bank or mobile-money details.",403,"PAYMENT_PARTICULARS_SIGNER_ONLY");
      if(row.particularsMode!=="signer")throw fail("Signer-provided receiving details are required.",409,"PAYMENT_PARTICULARS_ENTRY_FORBIDDEN");
      if(!particulars||typeof particulars!=="object"||Array.isArray(particulars))throw fail("Payment particulars are required.");
      if(row.status==="PAID")throw fail("Paid payment particulars are locked; a paid row cannot be reopened.",409,"PAYMENT_PARTICULARS_LOCKED");
      const requestedPaymentMethod=clean(particulars.paymentMethod).toLowerCase();
      const paymentMethod=clean(row.paymentMethod||requestedPaymentMethod).toLowerCase();
      if(!METHODS.has(paymentMethod))throw fail("The requester has not selected a valid payment method for this payee.",422,"PAYMENT_SHEET_PAYMENT_METHOD_INVALID");
      if(row.paymentMethod&&requestedPaymentMethod&&requestedPaymentMethod!==paymentMethod)throw fail("The payment method is fixed by the requester and cannot be changed by the signer.",403,"PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
      const normalizedParticulars={...particulars,paymentMethod};
      if(paymentMethod==="mobile_money"&&(!clean(normalizedParticulars.provider)||!clean(normalizedParticulars.mobileNumber)||!clean(normalizedParticulars.registeredName)))throw fail("Mobile provider, mobile number and registered name are required.",422,"PAYMENT_PARTICULARS_INCOMPLETE");
      if(paymentMethod==="bank_account"&&(!clean(normalizedParticulars.bankName)||!clean(normalizedParticulars.accountName)||!clean(normalizedParticulars.accountNumber)))throw fail("Bank name, account name and account number are required.",422,"PAYMENT_PARTICULARS_INCOMPLETE");
      const existingParticulars=row.particularsCiphertext?await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}):null;
      const afterSignature=row.status==="SIGNED";
      const updated=updatePaymentParticulars({...row,particulars:existingParticulars},{particulars:normalizedParticulars,actorUid:actor.uid,now:now(),afterSignature});
      if(updated.particularsChanged===false)return {ok:true,status:row.status,particularsVersion:Number(row.particularsVersion||0),unchanged:true};
      const encrypted=await encryptPaymentParticulars(normalizedParticulars,{secret:secret(),envelopeId:id,signerId:row.signerId,version:updated.particularsVersion});
      const {particulars:discard,_transientParticulars,...safeRow}=updated;
      const next={...safeRow,paymentMethod,particularsCiphertext:encrypted};
      let reissueLink=null;
      if(afterSignature){
        next.signatureHistory=[...(row.signatureHistory||[]),{
          signedAt:row.signedAt||null,signedHash:row.signedHash||null,signatureHash:row.signatureHash||null,
          signedStorageId:row.signedStorageId||null,signatureStorageId:row.signatureStorageId||null,requesterPaymentDetailsStorageId:row.requesterPaymentDetailsStorageId||null,requesterPaymentDetailsHash:row.requesterPaymentDetailsHash||null,
          particularsVersion:Number(row.particularsVersion||0),supersededAt:now().toISOString()
        }].slice(-20);
        next.status="RESIGN_REQUIRED";next.confirmed=false;next.signedAt=null;next.signatureType=null;
        next.signatureHash=null;next.signedHash=null;next.signedStorageId=null;next.signatureStorageId=null;
        next.sessionTokenHash=null;next.sessionExpiresAt=null;next.emailLinkSessions=[];
        next.emailLinkSessionHash=null;next.emailLinkSessionStatus="revoked";next.emailLinkStatus="issued";
        const issued=await issueEmailSigningLink({envelopeId:id,signerId:row.signerId,email:row.email,now:now(),expiresAt:new Date(now().getTime()+7*24*60*60*1000).toISOString()});
        next.paymentInvitationExpiresAt=issued.record.expiresAt;
        const oldHash=String(row.tokenHash||"");
        next.emailLinkTokenHistory=[...(row.emailLinkTokenHistory||[]),...(oldHash?[{tokenHash:oldHash,status:"replaced",replacedAt:now().toISOString()}]:[])].slice(-20);
        next.tokenHash=issued.record.tokenHash;next.emailHash=issued.record.emailHash;next.invitationStatus="QUEUED";
        const base=String(appUrl||"").replace(/\/$/,"");
        if(/^https:\/\//i.test(base))reissueLink=base+"/?emailSignToken="+encodeURIComponent("irpa-payment-signer."+id+"."+row.signerId+"."+issued.token);
        record.status="IN_PROGRESS";
      }
      record.signers[index]=next;
      await appendAudit(record,{event:"PAYMENT_PARTICULARS_ENCRYPTED",actorUid:actor.uid,signerId:row.signerId,at:now().toISOString(),version:updated.particularsVersion,requiresResigning:afterSignature});
      await saveRecord(record);
      let notificationStatus="NOT_REQUIRED";
      if(afterSignature){
        try{
          if(!reissueLink||typeof sendSignerNotice!=="function")throw new Error("A secure signer re-invitation is unavailable.");
          const sent=await sendSignerNotice({email:row.email,link:reissueLink,kind:"signer"});
          if(sent?.accepted!==true)throw new Error("The re-signing invitation was not accepted by SMTP.");
          notificationStatus="SENT";record.signers[index].invitationStatus="SENT";
          await appendAudit(record,{event:"PAYMENT_RESIGN_INVITATION_SENT",actorUid:String(actor.uid),signerId:row.signerId,at:now().toISOString()});
        }catch(error){
          notificationStatus="FAILED";record.signers[index].invitationStatus="FAILED";
          await appendAudit(record,{event:"PAYMENT_RESIGN_INVITATION_FAILED",actorUid:String(actor.uid),signerId:row.signerId,at:now().toISOString(),code:String(error?.code||"MAIL_DELIVERY_FAILED")});
        }
        await saveRecord(record);
      }
      return {ok:true,status:record.signers[index].status,particularsVersion:updated.particularsVersion,requiresResigning:afterSignature,notificationStatus};
    },
    async verifyMobile({id,signerId,actor,numberMatched,registeredNameMatched}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==record.requesterUid)throw fail("Only the payer may verify mobile details.",403);
      const index=record.signers.findIndex(row=>row.signerId===String(signerId));
      if(index<0)throw fail("Signer row not found.",404);
      const existing=record.signers[index];
      if(!existing.particularsCiphertext)throw fail("Encrypted mobile particulars must be saved before verification.",409,"MOBILE_PARTICULARS_REQUIRED");
      const details=await decryptPaymentParticulars(existing.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:existing.signerId});
      if(!clean(details.mobileNumber)||!clean(details.registeredName))throw fail("A mobile number and registered name are required before verification.",409,"MOBILE_PARTICULARS_REQUIRED");
      const row=verifyMobileNumber(existing,{actorUid:actor.uid,numberMatched,registeredNameMatched,now:now()});
      record.signers[index]=row;
      record.audit.push({event:"MOBILE_NUMBER_MANUALLY_VERIFIED",actorUid:actor.uid,signerId:row.signerId,at:row.mobileVerifiedAt});
      await saveRecord(record);
      return {ok:true,mobileNumberVerified:true,mobileVerifiedByUid:row.mobileVerifiedByUid,mobileVerifiedAt:row.mobileVerifiedAt};
    },
    async getAudit({id,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid)&&String(actor?.uid||"")!==String(record.documentOwnerUid))throw fail("Only the document owner may read the payment-sheet audit trail.",403,"PAYMENT_SHEET_AUDIT_FORBIDDEN");
      await meta.create("paymentSheets_audit",crypto.randomUUID(),{paymentSheetId:record.id,...provenanceFields(record),event:"PAYMENT_SHEET_AUDIT_VIEWED",actorOffice:"Document Owner",actorUid:String(actor.uid),capacity:"DOCUMENT_OWNER",at:now().toISOString()});
      const events=await meta.list("paymentSheets_audit","paymentSheetId",id,200);
      return {ok:true,id,events:events.map(({id:_id,paymentSheetId,event,actorOffice,actorUid,capacity,at})=>({event,actorOffice,actorUid,capacity,at}))};
    },
import { PDFDocument, PDFName, StandardFonts, rgb } from "pdf-lib";
import { issueEmailSigningLink, inspectEmailSigningLink, createFreshSigningSession, markEmailSignerSigned } from "./emailSigning/index.mjs";
import { validateSignatureInput } from "./pdf.mjs";
import { randomHex } from "./util.mjs";

const METHODS = new Set(["mobile_money", "bank_account"]);
const CURRENCIES = /^[A-Z]{3}$/;
const HEX = /^[a-f0-9]{64}$/i;
const clean = value => String(value ?? "").trim();
const fail = (message, status=400, code="PAYMENT_SHEET_INVALID") => Object.assign(new Error(message), {status,code});
const iso = value => new Date(value).toISOString();

// Admit the full Finance function, including its registered personnel and finance-specific posts.
// Eligibility is still verified against the authenticated person's active register appointment.
export const PAYMENT_SHEET_PALETTE_FINANCE_ROLES = Object.freeze([
  "Finance Personnel",
  "Finance Person",
  "Finance",
  "Finance Department",
  "Finance Team",
  "Finance Manager",
  "Finance Officer",
  "Finance Assistant",
  "Finance Administrator",
  "Finance Clerk",
  "Finance Attendant",
  "Accountant",
  "Accounts Officer",
  "Accounts Assistant",
  "Treasurer",
  "Director Finance & Administration",
  "Director of Finance and Administration",
  "Director Finance and Administration"
]);
export const PAYMENT_SHEET_PALETTE_AUTHORITY_ROLES = Object.freeze([
  "Executive Director",
  "Directorate of Internal Oversight",
  "Internal Oversight",
  "Internal Oversight Personnel",
  "Internal Oversight Officer",
  "Internal Oversight Staff",
  "Director of Internal Oversight",
  // Retain the legacy Employee Register label for the same DIO office.
  "Director Internal Oversight",
  ...PAYMENT_SHEET_PALETTE_FINANCE_ROLES
]);

// The verifier must resolve an active Member/Employee register appointment for the authenticated UID.
export async function resolvePaymentSheetPaletteAuthority({user,verifyAuthority,verifyOffice}={}) {
  if(!String(user?.uid||"").trim()||!String(user?.token||"").trim())return null;
  const verifyRole=async role=>{
    if(typeof verifyAuthority!=="function")return false;
    try{
      const result=await verifyAuthority(user,role);
      return result?.verified===true&&clean(result.authorityRole).toLowerCase()===role.toLowerCase();
    }catch(error){
      if([401,403].includes(Number(error?.status)))return false;
      throw error;
    }
  };
  // The ED remains a named office; Finance and the Directorate are resolved by
  // authenticated active register office/department assignments, not finite job-title lists.
  if(await verifyRole("Executive Director"))return "Executive Director";
  if(typeof verifyOffice==="function"){
    for(const office of ["Finance","Finance Department","Finance Office","Finance Unit","Finance & Administration","Finance and Administration","Finance Administration"]){
      if(await verifyOffice(user,office)===true)return office;
    }
    for(const office of ["Directorate of Internal Oversight","Internal Oversight"]){
      if(await verifyOffice(user,office)===true)return office;
    }
  }
  // Retain exact legacy register-role support for older records while the department
  // assignment fields remain the authoritative path for the complete functions.
  for(const role of PAYMENT_SHEET_PALETTE_AUTHORITY_ROLES){
    if(role==="Executive Director")continue;
    if(await verifyRole(role))return role;
  }
  return null;
}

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


const PNG_SIGNATURE=Uint8Array.from([137,80,78,71,13,10,26,10]);
const PNG_CRC_TABLE=(()=>{const table=new Uint32Array(256);for(let n=0;n<256;n++){let value=n;for(let k=0;k<8;k++)value=(value&1)?(0xedb88320^(value>>>1)):(value>>>1);table[n]=value>>>0;}return table;})();
function pngCrc32(type,data){let crc=0xffffffff;for(const value of type)crc=PNG_CRC_TABLE[(crc^value)&255]^(crc>>>8);for(const value of data)crc=PNG_CRC_TABLE[(crc^value)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
function paethPredictor(a,b,c){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
function rectangleUnionArea(rects){
 const edges=[...new Set(rects.flatMap(rect=>[rect.left,rect.right]))].sort((a,b)=>a-b);
 let area=0;
 for(let index=0;index<edges.length-1;index++){
  const left=edges[index],right=edges[index+1];
  if(right<=left)continue;
  const intervals=rects.filter(rect=>rect.left<right&&rect.right>left)
   .map(rect=>[rect.top,rect.bottom]).filter(([top,bottom])=>bottom>top).sort((a,b)=>a[0]-b[0]);
  let covered=0,start=null,end=null;
  for(const [top,bottom] of intervals){
   if(start===null){start=top;end=bottom;}
   else if(top<=end)end=Math.max(end,bottom);
   else{covered+=end-start;start=top;end=bottom;}
  }
  if(start!==null)covered+=end-start;
  area+=(right-left)*covered;
 }
 return area;
}
export async function decodeAndValidateMaskedPaymentPng(bytes,{expectedWidth,expectedHeight,pageNumber,allowedRegions=[],maxBytes=8*1024*1024,maxPixels=2000000}={}){
 const input=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes||[]);
 if(input.length<57||input.length>maxBytes||!PNG_SIGNATURE.every((v,i)=>input[i]===v))throw fail("Signer page must be a PNG image within the upload limit.",422,"PAYMENT_SHEET_PAGE_NOT_PNG");
 const view=new DataView(input.buffer,input.byteOffset,input.byteLength);
 let offset=8,width=0,height=0,bitDepth=0,colorType=0,interlace=0,seenHeader=false,seenData=false,ended=false;
 const compressed=[];
 while(offset+12<=input.length){
  const length=view.getUint32(offset,false);offset+=4;
  if(length>maxBytes||offset+4+length+4>input.length)throw fail("PNG chunk length is invalid or exceeds the upload limit.",422,"PAYMENT_SHEET_PNG_INVALID");
  const type=input.subarray(offset,offset+4);offset+=4;
  const data=input.subarray(offset,offset+length);offset+=length;
  const expectedCrc=view.getUint32(offset,false);offset+=4;
  if(pngCrc32(type,data)!==expectedCrc)throw fail("PNG chunk checksum validation failed.",422,"PAYMENT_SHEET_PNG_CRC");
  const name=String.fromCharCode(...type);
  if(!seenHeader&&name!=="IHDR")throw fail("PNG header must be the first chunk.",422,"PAYMENT_SHEET_PNG_INVALID");
  if(name==="IHDR"){
   if(seenHeader||length!==13)throw fail("PNG header is duplicated or malformed.",422,"PAYMENT_SHEET_PNG_INVALID");
   const header=new DataView(data.buffer,data.byteOffset,data.byteLength);
   width=header.getUint32(0,false);height=header.getUint32(4,false);bitDepth=data[8];colorType=data[9];interlace=data[12];
   if(!width||!height||bitDepth!==8||colorType!==6||data[10]!==0||data[11]!==0||interlace!==0)throw fail("PNG must be a non-interlaced 8-bit RGBA image.",422,"PAYMENT_SHEET_PNG_FORMAT");
   if(width*height>maxPixels)throw fail("PNG page exceeds the decoded-pixel limit.",413,"PAYMENT_SHEET_PNG_TOO_LARGE");
   if(width!==Number(expectedWidth)||height!==Number(expectedHeight))throw fail("PNG page dimensions do not match the original PDF page.",422,"PAYMENT_SHEET_PAGE_DIMENSIONS");
   seenHeader=true;
  }else if(name==="IDAT"){
   if(ended||!seenHeader)throw fail("PNG image data is not contiguous or is out of order.",422,"PAYMENT_SHEET_PNG_INVALID");
   seenData=true;compressed.push(data);
  }else if(name==="IEND"){
   if(length!==0||!seenData)throw fail("PNG end marker is invalid.",422,"PAYMENT_SHEET_PNG_INVALID");
   ended=true;break;
  }else{
   if(seenData)throw fail("PNG contains unsupported chunks after image data.",422,"PAYMENT_SHEET_PNG_INVALID");
   if((type[0]&32)===0)throw fail("PNG contains an unsupported critical chunk.",422,"PAYMENT_SHEET_PNG_INVALID");
   if(name==="acTL"||name==="fcTL"||name==="fdAT")throw fail("Animated PNG pages are not accepted.",422,"PAYMENT_SHEET_PNG_ANIMATED");
  }
 }
 if(!seenHeader||!seenData||!ended||offset!==input.length)throw fail("PNG is incomplete or contains trailing data.",422,"PAYMENT_SHEET_PNG_INVALID");
 const compressedLength=compressed.reduce((sum,part)=>sum+part.length,0);
 if(!compressedLength||compressedLength>maxBytes)throw fail("PNG compressed data exceeds the upload limit.",413,"PAYMENT_SHEET_PNG_TOO_LARGE");
 const zlibBytes=new Uint8Array(compressedLength);let cursor=0;for(const part of compressed){zlibBytes.set(part,cursor);cursor+=part.length;}
 let decoded;
 try{const stream=new Blob([zlibBytes]).stream().pipeThrough(new DecompressionStream("deflate"));decoded=new Uint8Array(await new Response(stream).arrayBuffer());}
 catch{throw fail("PNG image data could not be decompressed.",422,"PAYMENT_SHEET_PNG_DECODE");}
 const stride=width*4,expectedLength=(stride+1)*height;
 if(decoded.length!==expectedLength)throw fail("PNG decoded data length does not match its dimensions.",422,"PAYMENT_SHEET_PNG_DECODE");
 const rgba=new Uint8Array(stride*height);
 for(let y=0;y<height;y++){
  const filter=decoded[y*(stride+1)],sourceStart=y*(stride+1)+1,targetStart=y*stride;
  if(filter>4)throw fail("PNG uses an unsupported row filter.",422,"PAYMENT_SHEET_PNG_FILTER");
  for(let i=0;i<stride;i++){
   const raw=decoded[sourceStart+i],left=i>=4?rgba[targetStart+i-4]:0,above=y?rgba[targetStart-stride+i]:0,upperLeft=y&&i>=4?rgba[targetStart-stride+i-4]:0;
   const predictor=filter===0?0:filter===1?left:filter===2?above:filter===3?Math.floor((left+above)/2):paethPredictor(left,above,upperLeft);
   rgba[targetStart+i]=(raw+predictor)&255;
  }
 }
 const permittedByPage=(Array.isArray(allowedRegions)?allowedRegions:[]).filter(region=>Number(region?.page)===Number(pageNumber));
 const rects=permittedByPage.map(region=>({left:Math.max(0,Math.floor(Number(region.x)*width/100)),right:Math.min(width,Math.ceil((Number(region.x)+Number(region.width))*width/100)),top:Math.max(0,Math.floor(Number(region.y)*height/100)),bottom:Math.min(height,Math.ceil((Number(region.y)+Number(region.height))*height/100))}));
 const permittedPixelArea=rectangleUnionArea(rects),visibleFraction=permittedPixelArea/(width*height);
 if(visibleFraction>0.70+1e-9)throw fail("Marked signer regions expose more than 70% of this page. The copy is rejected to prevent broad or missing redaction.",422,"PAYMENT_SHEET_MASK_COVERAGE_TOO_HIGH");
 for(let y=0;y<height;y++){
  const intervals=rects.filter(rect=>y>=rect.top&&y<rect.bottom).sort((a,b)=>a.left-b.left);
  let intervalIndex=0,allowedEnd=0;
  for(let x=0;x<width;x++){
   while(intervalIndex<intervals.length&&x>=intervals[intervalIndex].right){intervalIndex++;allowedEnd=0;}
   if(intervalIndex<intervals.length&&x>=intervals[intervalIndex].left){allowedEnd=Math.max(allowedEnd,intervals[intervalIndex].right);if(x<allowedEnd)continue;}
   const at=(y*width+x)*4;
   if(rgba[at]!==0||rgba[at+1]!==0||rgba[at+2]!==0||rgba[at+3]!==255)throw fail("Signer PNG contains non-black pixels outside the explicitly permitted regions.",422,"PAYMENT_SHEET_COPY_UNMASKED_PIXELS");
  }
 }
 return {width,height,rgba,bytes:input};
}
export function expectedPaymentPagePixels(page){
 const crop=page.getCropBox(),angle=((Number(page.getRotation?.().angle)||0)%360+360)%360,rotated=angle===90||angle===270;
 return {width:Math.ceil((rotated?crop.height:crop.width)*2),height:Math.ceil((rotated?crop.width:crop.height)*2),pageWidth:rotated?crop.height:crop.width,pageHeight:rotated?crop.width:crop.height};
}
export async function createPaymentPdfFromPngPages(pages,pageSizes){
 const pdf=await PDFDocument.create({updateMetadata:false});
 for(let index=0;index<pages.length;index++){
  const image=await pdf.embedPng(pages[index].bytes),size=pageSizes[index],page=pdf.addPage([size.pageWidth,size.pageHeight]);
  page.drawImage(image,{x:0,y:0,width:size.pageWidth,height:size.pageHeight});
 }
 pdf.context.trailerInfo.Info=undefined;
 return new Uint8Array(await pdf.save({useObjectStreams:false,addDefaultPage:false,updateMetadata:false}));
}

export function validatePreparedPaymentInput(input) {
  if(input?.documentType!=="PAYMENT_SHEET")throw fail("Payment-sheet workflow must be explicitly selected.");
  if(!clean(input.title)||!clean(input.period))throw fail("Payment sheet title and period are required.");
  const ownerEmail=clean(input.ownerCollectionEmail).toLowerCase();
  if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(ownerEmail)||ownerEmail.length>254)throw fail("A valid document-owner collection email is required.",422,"PAYMENT_SHEET_OWNER_EMAIL_REQUIRED");
  const required=["title","period","currency","headings","declaration"];
  const categories=new Set((input.sharedRegions||[]).map(region=>region?.category));
  for(const category of required)if(!categories.has(category))throw fail("Mark the shared "+category+" region before preparing signer copies.",422,"PAYMENT_SHEET_MASKING_REQUIRED");
  if(!Array.isArray(input.sharedRegions)||input.sharedRegions.some(region=>!validRect(region)))throw fail("Shared payment-sheet regions are invalid.",422,"PAYMENT_SHEET_MASKING_REQUIRED");
  if(!Array.isArray(input.signers)||!input.signers.length||input.signers.length>10)throw fail("Payment sheets require between one and ten signers.");
  const signerIds=new Set(),emails=new Set();
  const signers=input.signers.map((signer,index)=>{
    const signerId=clean(signer.signerId),email=clean(signer.email).toLowerCase();
    if(!signerId||signerIds.has(signerId)||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)||emails.has(email))throw fail("Each signer requires a unique ID and email address.");
    signerIds.add(signerId);emails.add(email);
    if(!validRect(signer.rowRegion)||!validRect(signer.signatureField))throw fail("Every signer requires a marked row and signature field.",422,"PAYMENT_SHEET_MASKING_REQUIRED");
    if(email===ownerEmail)throw fail("The owner collection email must be distinct from every signer email.",422,"PAYMENT_SHEET_OWNER_EMAIL_MUST_BE_DISTINCT");
    const amount=Number(signer.amount),currency=clean(signer.currency).toUpperCase(),paymentMethod=clean(signer.paymentMethod);
    if(!Number.isFinite(amount)||amount<=0||amount>1e12)throw fail("Enter a positive payer-authorised amount for every signer.",422,"PAYMENT_SHEET_AMOUNT_INVALID");
    if(!CURRENCIES.test(currency))throw fail("Use a three-letter ISO currency code.",422,"PAYMENT_SHEET_CURRENCY_INVALID");
    if(!METHODS.has(paymentMethod))throw fail("Payment method must be mobile money or bank account.",422,"PAYMENT_SHEET_PAYMENT_METHOD_INVALID");
    return {signerId,signerName:clean(signer.signerName),email,rowIndex:index,rowRegion:signer.rowRegion,signatureField:signer.signatureField,amount,currency,paymentMethod,particularsMode:"signer"};
  });
  for(const shared of input.sharedRegions){
    for(const signer of signers){
      if(paymentRegionsOverlap(shared,signer.rowRegion)||paymentRegionsOverlap(shared,signer.signatureField))
        throw fail("A shared field overlaps a signer-only payment row or signature area. Separate the markings before preparing copies.",422,"PAYMENT_SHEET_MASK_REGION_OVERLAP");
    }
  }
  for(let index=0;index<signers.length;index++){
    for(let other=index+1;other<signers.length;other++){
      const left=[signers[index].rowRegion,signers[index].signatureField],right=[signers[other].rowRegion,signers[other].signatureField];
      if(left.some(a=>right.some(b=>paymentRegionsOverlap(a,b))))
        throw fail("Two signers' payment rows or signature regions overlap. Each signer's information must be isolated.",422,"PAYMENT_SHEET_MASK_REGION_OVERLAP");
    }
  }
  return {title:clean(input.title),period:clean(input.period),ownerCollectionEmail:ownerEmail,sharedRegions:input.sharedRegions,signers};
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
function paymentRegionsOverlap(a,b){
  return Number(a.page)===Number(b.page)&&Number(a.x)<Number(b.x)+Number(b.width)&&Number(b.x)<Number(a.x)+Number(a.width)&&Number(a.y)<Number(b.y)+Number(b.height)&&Number(b.y)<Number(a.y)+Number(a.height);
}

function paymentRegionUnionArea(regions){
  const edges=[...new Set(regions.flatMap(region=>[Number(region.x),Number(region.x)+Number(region.width)]))].sort((a,b)=>a-b);
  let area=0;
  for(let index=0;index<edges.length-1;index++){
    const left=edges[index],right=edges[index+1];
    if(right<=left)continue;
    const intervals=regions.filter(region=>Number(region.x)<right&&Number(region.x)+Number(region.width)>left)
      .map(region=>[Number(region.y),Number(region.y)+Number(region.height)]).filter(([top,bottom])=>bottom>top).sort((a,b)=>a[0]-b[0]);
    let covered=0,start=null,end=null;
    for(const [top,bottom] of intervals){
      if(start===null){start=top;end=bottom;}
      else if(top<=end)end=Math.max(end,bottom);
      else{covered+=end-start;start=top;end=bottom;}
    }
    if(start!==null)covered+=end-start;
    area+=(right-left)*covered;
  }
  return area;
}

function assertPaymentMaskGeometry({sharedRegions,signers}){
  const shared=Array.isArray(sharedRegions)?sharedRegions:[];
  const rows=Array.isArray(signers)?signers:[];
  for(const region of shared){
    for(const signer of rows){
      if(paymentRegionsOverlap(region,signer.rowRegion)||paymentRegionsOverlap(region,signer.signatureField))
        throw fail("A shared field overlaps a signer-only payment row or signature area. Separate the markings before preparing copies.",422,"PAYMENT_SHEET_MASK_REGION_OVERLAP");
    }
  }
  for(let index=0;index<rows.length;index++){
    for(let other=index+1;other<rows.length;other++){
      const left=[rows[index].rowRegion,rows[index].signatureField],right=[rows[other].rowRegion,rows[other].signatureField];
      if(left.some(a=>right.some(b=>paymentRegionsOverlap(a,b))))
        throw fail("Two signers' payment rows or signature regions overlap. Each signer's information must be isolated.",422,"PAYMENT_SHEET_MASK_REGION_OVERLAP");
    }
  }
  const pages=[...new Set([...shared,...rows.flatMap(signer=>[signer.rowRegion,signer.signatureField])].map(region=>Number(region.page)))];
  for(const signer of rows){
    for(const page of pages){
      const visible=[...shared,...[signer.rowRegion,signer.signatureField]].filter(region=>Number(region.page)===page);
      if(paymentRegionUnionArea(visible)>7000+1e-7)
        throw fail("Marked signer regions expose more than 70% of page "+page+". Narrow the marked areas so unassigned payment details stay masked.",422,"PAYMENT_SHEET_MASK_COVERAGE_TOO_HIGH");
    }
  }
  return true;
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
  assertPaymentMaskGeometry({sharedRegions:input.sharedRegions,signers});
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

export async function assertSanitizedRasterPaymentPdf(bytes) {
  let pdf;
  try { pdf=await PDFDocument.load(new Uint8Array(bytes),{updateMetadata:false}); }
  catch { throw fail("The non-owner payment PDF could not be inspected for hidden content.",422,"PAYMENT_SHEET_COPY_SANITIZATION_FAILED"); }
  const failures=[];
  const metadata=[pdf.getTitle(),pdf.getAuthor(),pdf.getSubject(),pdf.getCreator(),pdf.getProducer()].some(value=>String(value||"").trim());
  if(metadata)failures.push("document-metadata");
  const forbiddenCatalog=[ "Names","Metadata","AcroForm","OCProperties","OpenAction","AA","AF" ];
  const catalogFlags=forbiddenCatalog.filter(name=>pdf.catalog.get(PDFName.of(name))!==undefined);
  if(catalogFlags.length)failures.push("catalog:"+catalogFlags.join(","));
  for(const [index,page] of pdf.getPages().entries()){
    const resourcesRef=page.node.Resources();
    const resources=resourcesRef?pdf.context.lookup(resourcesRef):null;
    const xObjectRef=resources?.get(PDFName.of("XObject"));
    const fontRef=resources?.get(PDFName.of("Font"));
    const xObjects=xObjectRef?pdf.context.lookup(xObjectRef):null;
    const fonts=fontRef?pdf.context.lookup(fontRef):null;
    const entries=xObjects&&typeof xObjects.entries==="function"?xObjects.entries():[];
    const imageOnly=entries.length>0&&entries.every(([,reference])=>{
      const object=pdf.context.lookup(reference);
      const subtype=object?.dict?.get?.(PDFName.of("Subtype"))||object?.get?.(PDFName.of("Subtype"));
      return subtype?.toString()==="/Image";
    });
    if(!imageOnly)failures.push("page-"+(index+1)+":non-image-xobject");
    if(fonts&&typeof fonts.entries==="function"&&fonts.entries().length>0)failures.push("page-"+(index+1)+":font-resource");
    const annotations=page.node.Annots();
    const annotationCount=typeof annotations?.size==="function"?annotations.size():annotations?.asArray?.().length??(annotations===undefined?0:1);
    if(annotationCount>0)failures.push("page-"+(index+1)+":annotations");
    if(page.node.Contents()===undefined)failures.push("page-"+(index+1)+":missing-content");
    for(const name of ["Metadata","OC","AA","AF"])if(page.node.get(PDFName.of(name))!==undefined)failures.push("page-"+(index+1)+":hidden-"+name.toLowerCase());
  }
  if(failures.length)throw fail("The non-owner payment PDF is not a flattened image-only copy ("+failures.join("; ")+").",422,"PAYMENT_SHEET_COPY_SANITIZATION_FAILED");
  return true;
}

export async function createIrreversibleSignerCopy({sourceBytes,originalHash,signer,sharedRegions,renderMaskedPdf}) {
  assertPaymentMaskGeometry({sharedRegions,signers:[signer]});
  if(typeof renderMaskedPdf!=="function") throw fail("Secure raster masking engine is unavailable. Sending is blocked; original PDF fallback is prohibited.",503,"PAYMENT_SHEET_MASKING_ENGINE_UNAVAILABLE");
  const result=await renderMaskedPdf({sourceBytes:new Uint8Array(sourceBytes),signer,sharedRegions,allowedRegions:[...sharedRegions,signer.rowRegion,signer.signatureField],maskAllUnmarked:true,rasterizeBeforeMask:true,stripTextAndAttachments:true});
  if(!result?.bytes||result.irreversible!==true||result.sourceContentRemoved!==true||result.maskedAllUnmarked!==true) throw fail("The signer copy could not be proven irreversibly masked. Sending is blocked.",422,"PAYMENT_SHEET_MASKING_NOT_VERIFIED");
  await assertSanitizedRasterPaymentPdf(result.bytes);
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


function stripPaymentPdfMetadata(pdf) {
  const trailerInfo=pdf.context.trailerInfo||{};
  pdf.context.trailerInfo=Object.fromEntries(Object.entries(trailerInfo).filter(([key])=>key!=="Info"));
  for(const key of ["Metadata","AcroForm","Names","OCProperties","OpenAction","AA","AF"])pdf.catalog.delete(PDFName.of(key));
  for(const page of pdf.getPages()){
    for(const name of ["Annots","Metadata","OC","AA","AF"])page.node.delete(PDFName.of(name));
    const resources=page.node.Resources?.();
    resources?.delete?.(PDFName.of("Properties"));
  }
  return pdf;
}

export function createRequesterPaymentDetailsPdf({record,row,particulars}) {
  if(!record||!row||!particulars||typeof particulars!=="object")throw fail("Confirmed signer payment particulars are required.",422,"PAYMENT_REQUESTER_PAYMENT_DETAILS_UNAVAILABLE");
  const method=String(row.paymentMethod||"");
  if(!METHODS.has(method))throw fail("Requester-declared payment method is invalid.",422,"PAYMENT_METHOD_INVALID");
  if(method==="bank_account"&&(!clean(particulars.bankName)||!clean(particulars.accountName)||!clean(particulars.accountNumber)))throw fail("Bank account details are incomplete.",422,"PAYMENT_PARTICULARS_INCOMPLETE");
  if(method==="mobile_money"&&(!clean(particulars.provider)||!clean(particulars.mobileNumber)||!clean(particulars.registeredName)))throw fail("Mobile-money details are incomplete.",422,"PAYMENT_PARTICULARS_INCOMPLETE");
  return (async()=>{
    const pdf=stripPaymentPdfMetadata(await PDFDocument.create({updateMetadata:false}));
    const page=pdf.addPage([595.28,841.89]),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
    let y=790;
    const line=(label,value,strong=false)=>{
      page.drawText(String(label||"").slice(0,72),{x:42,y,size:strong?12:9,font:strong?bold:font,color:rgb(.12,.16,.14)});
      y-=18;
      if(value!==undefined&&value!==null&&String(value)!==""){
        page.drawText(String(value).slice(0,120),{x:58,y,size:9,font,color:rgb(.12,.16,.14)});y-=19;
      }
    };
    line("IRPA CONFIDENTIAL PAYMENT PARTICULARS",null,true);
    line("Payment sheet reference",record.id);
    line("Document",record.title);
    line("Signer / account beneficiary",row.signerName);
    line("Amount authorised by requester",String(row.amount)+" "+String(row.currency));
    line("Payment mode declared by requester",method==="bank_account"?"Bank transfer":"Mobile money");
    if(method==="bank_account"){
      line("Bank",particulars.bankName);
      line("Account name",particulars.accountName);
      line("Account number",particulars.accountNumber);
      if(particulars.branch)line("Branch",particulars.branch);
      if(particulars.swiftCode)line("SWIFT / BIC",particulars.swiftCode);
    }else{
      line("Mobile-money provider",particulars.provider);
      line("Registered account name",particulars.registeredName);
      line("Mobile number",particulars.mobileNumber);
    }
    line("Signature status","SIGNED");
    line("Prepared by","IRPA Payment Sheet Gateway");
    line("Confidentiality","Requester-only document for effecting the authorised payment.");
    stripPaymentPdfMetadata(pdf);
    return pdf.save({updateMetadata:false});
  })();
}

export function createFinancePaymentPdf({record,rows}) {
  const eligible=rows.filter(row=>["SIGNED","PAID"].includes(row.status)&&row.confirmed===true&&row.flagged!==true&&
    (row.paymentMethod!=="mobile_money"||row.mobileNumberVerified===true));
  return (async()=>{
    const pdf=stripPaymentPdfMetadata(await PDFDocument.create({updateMetadata:false}));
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
    stripPaymentPdfMetadata(pdf);
    return pdf.save({updateMetadata:false});
  })();
}



export function resolvePaymentSheetRecordProvenance({input={},id="",actualDataGateOpen=false}={}) {
  const actual=actualDataGateOpen===true&&input?.dataMode==="ACTUAL"&&input?.actualDataConfirmed===true;
  return actual
    ? {recordOrigin:"ACTUAL",environment:"ACTUAL",trialData:false,fixture:false,fixtureRunId:null}
    : {recordOrigin:"TRIAL",environment:"TRIAL",trialData:true,fixture:true,fixtureRunId:String(id||"").slice(0,120)};
}

export function createPaymentSheetService({meta,storage,env,renderMaskedPdf,notifyRequester,sendInvitation,audit,resolvePaymentFinanceAuthority,resolveActualDataGate,resolvePaymentSheetAuthoriserCandidates,assertPaymentSheetAuthoriserEligible,resolvePaymentSheetFinanceAttendant,verifyPaymentSheetExecutiveDirector,now=()=>new Date()}={}) {
  if(!meta||!storage) throw new Error("Payment Sheet metadata and private storage adapters are required.");
  const secret=()=>env?.IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY||"";
  const actualDataGateOpen=async()=>typeof resolveActualDataGate==="function"&&await resolveActualDataGate()===true;
  const resolveCurrentFinanceAttendant=async uid=>{
    if(typeof resolvePaymentSheetFinanceAttendant!=="function")throw fail("Employee Register / Member Register Finance-attendant lookup is unavailable.",503,"PAYMENT_SHEET_FINANCE_ATTENDANT_RESOLVER_UNAVAILABLE");
    const current=await resolvePaymentSheetFinanceAttendant(String(uid||""));
    if(!current?.uid||String(current.uid)!==String(uid||""))throw fail("Select an active Employee Register or Member Register identity for the Finance attendant.",422,"PAYMENT_SHEET_FINANCE_ATTENDANT_INVALID");
    if(!["employees","members"].includes(String(current.sourceCollection||"")))throw fail("The Finance attendant must be resolved from an Employee Register or Member Register record.",403,"PAYMENT_SHEET_FINANCE_ATTENDANT_SOURCE_INVALID");
    return {uid:String(current.uid),sourceCollection:String(current.sourceCollection),sourceRecordId:String(current.sourceRecordId||""),displayName:String(current.displayName||current.uid),engagementType:current.engagementType?String(current.engagementType):null};
  };
  const currentFinanceAttendantForRecord=async record=>{
    const uid=String(record.financeAttendantUid||"").trim();
    if(!uid)throw fail("This payment sheet has no assigned Finance attendant.",403,"PAYMENT_SHEET_FINANCE_ATTENDANT_NOT_ASSIGNED");
    return resolveCurrentFinanceAttendant(uid);
  };
  const isPaymentSheetExecutiveDirector=async actor=>typeof verifyPaymentSheetExecutiveDirector==="function"&&await verifyPaymentSheetExecutiveDirector(actor)===true;
  const selectCurrentAuthoriser=async requesterUid=>{
    if(typeof resolvePaymentSheetAuthoriserCandidates!=="function")throw fail("The Employee Register and active ED-delegation resolver is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE");
    const resolved=await resolvePaymentSheetAuthoriserCandidates(String(requesterUid||""));
    const candidates=Array.isArray(resolved)?resolved.filter(item=>item&&String(item.uid||"").trim()&&String(item.uid)!==String(requesterUid||"")):[];
    if(!candidates.length)throw fail("No non-requester payment-sheet AUTHORISER is currently eligible in the Employee Register and ED-delegation records.",403,"PAYMENT_SHEET_AUTHORISER_UNAVAILABLE");
    const isExecutiveDirector=item=>[item.authorityRole,item.appointmentTitle].some(value=>String(value||"").trim().toLowerCase().replace(/[^a-z]/g,"")==="executivedirector");
    const chosen=candidates.find(isExecutiveDirector)||candidates[0];
    const email=clean(chosen.email).toLowerCase();
    if(!email||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))throw fail("The selected Employee Register authoriser has no valid registered email address for the existing e-signature email link.",503,"PAYMENT_SHEET_AUTHORISER_EMAIL_UNAVAILABLE");
    return {uid:String(chosen.uid),displayName:String(chosen.displayName||chosen.uid),email,authorityRole:String(chosen.authorityRole||""),appointmentTitle:String(chosen.appointmentTitle||""),delegated:chosen.delegated===true,delegationId:chosen.delegationId||null,edUid:chosen.edUid||null,delegationScope:chosen.delegationScope||null,ruleVersion:String(chosen.ruleVersion||""),employeeRegisterId:String(chosen.employeeRegisterId||chosen.uid)};
  };
  const revalidateCurrentAuthoriser=async(record,actor)=>{
    if(typeof assertPaymentSheetAuthoriserEligible!=="function")throw fail("The Employee Register authoriser recheck is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RECHECK_UNAVAILABLE");
    if(!record.authoriser?.uid||String(actor?.uid||"")!==String(record.authoriser.uid)||String(actor?.uid||"")===String(record.requesterUid||""))throw fail("Only the current non-requester AUTHORISER may decide payment rows.",403,"PAYMENT_SHEET_AUTHORISER_FORBIDDEN");
    const current=await assertPaymentSheetAuthoriserEligible({requesterUid:String(record.requesterUid),authoriserUid:String(actor.uid)});
    if(String(current?.uid||"")!==String(actor.uid))throw fail("The AUTHORISER is no longer eligible in the current Employee Register and active ED-delegation records.",403,"PAYMENT_SHEET_AUTHORISER_CHANGED");
    const registeredEmail=clean(current.email).toLowerCase();
    if(!registeredEmail||registeredEmail!==clean(actor.email).toLowerCase())throw fail("The authenticated email does not match the current Employee Register authoriser identity.",403,"PAYMENT_SHEET_AUTHORISER_EMAIL_MISMATCH");
    return current;
  };
  const refreshAuthoriser=async(record,{appUrl,sendLink}={})=>{
    const current=await selectCurrentAuthoriser(record.requesterUid),previous=record.authoriser||{};
    const changed=String(previous.uid||"")!==current.uid||String(previous.delegationId||"")!==String(current.delegationId||"")||String(previous.authorityRole||"")!==current.authorityRole;
    if(changed){
      record.authoriser=current;record.authoriserAssignedAt=now().toISOString();record.authoriserNotificationStatus="NOT_SENT";
      await appendAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_RESOLVED",actorUid:"SYSTEM",authoriserUid:current.uid,authorityRole:current.authorityRole,delegated:current.delegated,delegationId:current.delegationId,ruleVersion:current.ruleVersion,at:now().toISOString()});
      await saveRecord(record);
    }
    if(record.authoriserNotificationStatus!=="SENT"&&typeof sendLink==="function"&&/^https:\/\//i.test(String(appUrl||""))){
      try{
        const link=String(appUrl).replace(/\/$/,"")+"/?emailSignToken="+encodeURIComponent("irpa-payment-authoriser."+record.id);
        const sent=await sendLink({email:current.email,link,kind:"authoriser"});
        if(sent?.accepted!==true)throw new Error("Payment-sheet authoriser email was not accepted by the mail transport.");
        record.authoriserNotificationStatus="SENT";record.authoriserNotifiedAt=now().toISOString();
      }catch(error){
        record.authoriserNotificationStatus="FAILED";record.authoriserNotificationFailureCode=String(error?.code||"MAIL_DELIVERY_FAILED");
        await appendAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_NOTIFICATION_FAILED",actorUid:"SYSTEM",authoriserUid:current.uid,code:record.authoriserNotificationFailureCode,at:now().toISOString()});
      }
      await saveRecord(record);
    }
    return current;
  };
  const getRecord=async id=>{const value=await meta.get("paymentSheets",id);if(!value)throw fail("Payment sheet not found.",404,"PAYMENT_SHEET_NOT_FOUND");return value;};
  const saveRecord=async record=>{await meta.update("paymentSheets",record.id,record);return record;};
  const provenanceFields=record=>({recordOrigin:record.recordOrigin,environment:record.environment,trialData:record.trialData===true,fixture:record.fixture===true,fixtureRunId:record.fixtureRunId||null,confidentialityLevel:record.confidentialityLevel||"L2"});
  const appendAudit=async(record,event)=>{record.audit.push(event);if(typeof audit?.write==="function")await audit.write(crypto.randomUUID(),{paymentSheetId:record.id,...provenanceFields(record),...event});};
  const appendReadAudit=async(record,{event,actorOffice,actorUid,capacity})=>meta.create("paymentSheets_audit",crypto.randomUUID(),{paymentSheetId:record.id,...provenanceFields(record),event,actorOffice:String(actorOffice||"UNKNOWN_OFFICE"),actorUid:String(actorUid||""),capacity:String(capacity||"UNKNOWN_CAPACITY"),at:now().toISOString()});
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
  const buildCompiledSheet=async(record,{baseStorageId=record.originalStorageId,signerIds=null}={})=>{
    const original=await privateGet(baseStorageId);
    const pdf=await PDFDocument.load(original,{updateMetadata:false});
    const selected=signerIds?new Set(signerIds.map(String)):null;
    const textFont=await pdf.embedFont(StandardFonts.Helvetica);
    const drawFieldText=(field,value)=>{if(!field||!String(value||"").trim())return;const target=pdf.getPages()[Number(field.page||1)-1];if(!target)throw fail("A signer name or date field references a missing source page.",422,"PAYMENT_SHEET_TEXT_FIELD_INVALID");const box=target.getCropBox(),x=Number(field.x)*box.width/100+box.x,y=box.y+box.height-(Number(field.y)+Number(field.height))*box.height/100,w=Number(field.width)*box.width/100,h=Number(field.height)*box.height/100,size=Math.max(6,Math.min(9,h*.72));target.drawText(String(value).slice(0,80),{x,y:y+Math.max(1,(h-size)/2),size,font:textFont,maxWidth:w,color:rgb(0,0,0)});};
    for(const row of record.signers||[]){
      if(!["SIGNED","PAID"].includes(String(row.status))||!row.signatureStorageId||(selected&&!selected.has(String(row.signerId))))continue;
      const payloadBytes=await privateGet(row.signatureStorageId);
      let payload;
      try{payload=JSON.parse(new TextDecoder().decode(payloadBytes));}catch{throw fail("A stored signer signature could not be read for requester compilation.",409,"PAYMENT_COMPILED_SIGNATURE_INVALID");}
      const field=row.signatureField||{},page=pdf.getPages()[Number(field.page||1)-1];
      if(!page)throw fail("A signer signature field references a missing source page.",422,"PAYMENT_SHEET_SIGNATURE_FIELD_INVALID");
      const crop=page.getCropBox(),x=Number(field.x)*crop.width/100+crop.x,y=crop.y+crop.height-(Number(field.y)+Number(field.height))*crop.height/100,w=Number(field.width)*crop.width/100,h=Number(field.height)*crop.height/100;
      if(payload.type==="drawn"&&String(payload.value||"").startsWith("data:image/png;base64,")){
        const raw=payload.value.slice("data:image/png;base64,".length),imageBytes=Uint8Array.from(atob(raw),character=>character.charCodeAt(0)),image=await pdf.embedPng(imageBytes),scale=Math.min(w/image.width,h/image.height),width=image.width*scale,height=image.height*scale;
        page.drawImage(image,{x:x+(w-width)/2,y:y+(h-height)/2,width,height});
      }else if(payload.type==="typed"&&String(payload.value||"").trim()){
        const font=await pdf.embedFont(StandardFonts.HelveticaOblique),size=Math.max(7,Math.min(18,h*0.6));
        page.drawText(String(payload.value).slice(0,120),{x,y:y+Math.max(1,(h-size)/2),size,font,maxWidth:w,color:rgb(0,0,0)});
      }else throw fail("A stored signer signature has an unsupported format.",409,"PAYMENT_COMPILED_SIGNATURE_INVALID");
      drawFieldText(row.nameField,payload.signerName);
      drawFieldText(row.dateField,payload.signedDate);
    }
    const bytes=new Uint8Array(await pdf.save({useObjectStreams:false,updateMetadata:false}));
    const hash=await sha256Hex(bytes),storageId=await privatePut("payment-sheets/"+record.id+"/requester-compiled.pdf",bytes);
    return {storageId,hash};
  };
  const ownerSessionValid=async(record,token,user)=>{
    const value=String(token||"");
    return Boolean(record.ownerCollectionLinkStatus==="SENT"&&user?.emailVerified===true&&clean(user?.email).toLowerCase()===String(record.ownerCollectionEmail||"").toLowerCase()&&value&&await sha256Hex(value)===String(record.ownerCollectionSessionHash||"")&&String(record.ownerCollectionSessionUid||"")===String(user?.uid||"")&&Date.parse(String(record.ownerCollectionSessionExpiresAt||""))>now().getTime());
  };
  return Object.freeze({
    async acceptPayerTerms({id,actor,termsVersion}) {
      const record=await getRecord(id);
      if(!secret())throw fail("The existing payment-particulars encryption key is not configured; invitations are blocked.",503,"PAYMENT_SHEET_ENCRYPTION_UNAVAILABLE");
      if(String(actor?.uid||"")!==String(record.requesterUid)||String(actor?.uid||"")!==String(record.documentOwnerUid))throw fail("Only the authenticated payer may accept payment terms.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      if(record.status!=="PREPARED")throw fail("Payer terms must be accepted before invitations are sent.",409,"PAYMENT_TERMS_STATE");
      const version=String(termsVersion||"");
      if(version!=="IRPA-PAYMENT-TERMS-2026-12-v1")throw fail("The payment terms version is not recognised.",422,"PAYMENT_TERMS_VERSION_INVALID");
      record.termsVersion=version;record.termsAcceptedAt=now().toISOString();record.termsAcceptedByUid=String(actor.uid);
      await appendAudit(record,{event:"PAYMENT_TERMS_ACCEPTED",actorUid:String(actor.uid),at:record.termsAcceptedAt,version});
      await saveRecord(record);
      return {ok:true,termsVersion:version,acceptedAt:record.termsAcceptedAt};
    },
    async dispatchInvitations({id,actor,appUrl,sendLink}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid)||String(actor?.uid||"")!==String(record.documentOwnerUid))throw fail("Only the authenticated document owner may send this payment sheet.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      record.requesterEmail=clean(actor?.email).toLowerCase();
      const retrying=record.status==="INVITATION_FAILURE";
      if(record.status!=="PREPARED"&&!retrying)throw fail("This payment sheet is not ready for dispatch or a failed-delivery recovery.",409,"PAYMENT_SHEET_DISPATCH_STATE");
      if(record.termsAcceptedByUid!==String(actor.uid)||record.termsVersion!=="IRPA-PAYMENT-TERMS-2026-12-v1"||!record.termsAcceptedAt)throw fail("The payer must accept the current payment terms before dispatch.",409,"PAYMENT_TERMS_REQUIRED");
      if(typeof sendLink!=="function")throw fail("Payment-sheet mail transport is unavailable.",503,"PAYMENT_SHEET_MAIL_UNAVAILABLE");
      record.ownerCollectionLinkId=id;
      record.ownerCollectionLinkIssuedAt=record.ownerCollectionLinkIssuedAt||now().toISOString();
      const base=String(appUrl||"").replace(/\/$/,"");
      if(!/^https:\/\//i.test(base))throw fail("A secure application URL is required for payment-sheet links.",503,"PAYMENT_SHEET_APP_URL_UNAVAILABLE");
      const ownerLink=base+"/?emailSignToken="+encodeURIComponent("irpa-payment-owner."+id);
      const authoriser=await refreshAuthoriser(record,{appUrl:base,sendLink});
      record.status="DISPATCHING";
      await appendAudit(record,{event:retrying?"PAYMENT_SHEET_DISPATCH_RETRY_STARTED":"PAYMENT_SHEET_DISPATCH_STARTED",actorUid:String(actor.uid),at:now().toISOString(),signerCount:record.signers.length});
      await saveRecord(record);
      let saveQueue=Promise.resolve();
      const persistDispatchProgress=()=>{
        saveQueue=saveQueue.then(()=>saveRecord(record));
        return saveQueue;
      };
      const signerTasks=record.signers.map(async row=>{
        if(row.invitationStatus==="SENT")return {signerId:row.signerId,status:"ALREADY_SENT"};
        const previousTokenHash=String(row.tokenHash||"");
        const tokenSecret=randomHex(32);
        const issued=await issueEmailSigningLink({envelopeId:id,signerId:row.signerId,email:row.email,now:now(),secret:tokenSecret,expiresAt:new Date(now().getTime()+7*24*60*60*1000).toISOString()});
        row.paymentInvitationExpiresAt=issued.record.expiresAt;
        row.emailLinkTokenHistory=[...(row.emailLinkTokenHistory||[]),...(previousTokenHash?[{tokenHash:previousTokenHash,status:"replaced",replacedAt:now().toISOString()}]:[])].slice(-20);
        row.tokenHash=issued.record.tokenHash;row.emailHash=issued.record.emailHash;row.emailLinkStatus="issued";
        row.emailLinkSessions=[];
        const token=id+"."+row.signerId+"."+issued.token;
        const link=base+"/?emailSignToken="+encodeURIComponent("irpa-payment-signer."+token);
        let delivery;
        try{
          const sent=await sendLink({email:row.email,link,kind:"signer"});
          if(sent?.accepted!==true)throw new Error("Payment-sheet signer email was not accepted by SMTP.");
          row.invitationStatus="SENT";delivery={signerId:row.signerId,status:"SENT"};
        }catch(error){
          row.invitationStatus="FAILED";delivery={signerId:row.signerId,status:"FAILED",code:String(error?.code||"MAIL_DELIVERY_FAILED")};
        }
        await persistDispatchProgress();
        return delivery;
      });
      const authoriserTask=(async()=>{
        if(record.authoriserNotificationStatus==="SENT")return {status:"ALREADY_SENT",authoriserUid:authoriser.uid};
        try{
          const authoriserLink=base+"/?emailSignToken="+encodeURIComponent("irpa-payment-authoriser."+id);
          const sent=await sendLink({email:authoriser.email,link:authoriserLink,kind:"authoriser"});
          if(sent?.accepted!==true)throw new Error("Payment-sheet authoriser email was not accepted by SMTP.");
          record.authoriserNotificationStatus="SENT";record.authoriserNotifiedAt=now().toISOString();
          return {status:"SENT",authoriserUid:authoriser.uid};
        }catch(error){
          record.authoriserNotificationStatus="FAILED";record.authoriserNotificationFailureCode=String(error?.code||"MAIL_DELIVERY_FAILED");
          await appendAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_NOTIFICATION_FAILED",actorUid:"SYSTEM",authoriserUid:authoriser.uid,code:record.authoriserNotificationFailureCode,at:now().toISOString()});
          return {status:"FAILED",authoriserUid:authoriser.uid};
        }finally{await persistDispatchProgress();}
      })();
      const ownerTask=(async()=>{
        if(record.ownerCollectionLinkStatus==="SENT")return;
        try{
          const sent=await sendLink({email:record.ownerCollectionEmail,link:ownerLink,kind:"owner"});
          if(sent?.accepted!==true)throw new Error("Payment-sheet owner email was not accepted by SMTP.");
          record.ownerCollectionLinkSentAt=now().toISOString();record.ownerCollectionLinkStatus="SENT";
        }catch(error){
          record.ownerCollectionLinkStatus="FAILED";
          await appendAudit(record,{event:"PAYMENT_OWNER_COLLECTION_LINK_FAILED",at:now().toISOString(),code:String(error?.code||"MAIL_DELIVERY_FAILED")});
        }
        await persistDispatchProgress();
      })();
      const [deliveries,authoriserDelivery]=await Promise.all([Promise.all(signerTasks),authoriserTask,ownerTask]).then(results=>[results[0],results[1]]);
      for(const row of record.signers)if(row.invitationStatus==="SENT"&&row.workflowStatus==="PENDING")row.workflowStatus="SENT";
      record.status=record.signers.every(row=>row.invitationStatus==="SENT")&&record.ownerCollectionLinkStatus==="SENT"&&authoriserDelivery.status==="SENT"?"INVITATIONS_SENT":"INVITATION_FAILURE";
      await appendAudit(record,{event:"PAYMENT_SHEET_INVITATIONS_DISPATCHED",actorUid:String(actor.uid),at:now().toISOString(),deliveries:deliveries.map(({signerId,status})=>({signerId,status})),ownerLinkStatus:record.ownerCollectionLinkStatus||"NOT_SENT",authoriserUid:authoriser.uid,authoriserNotificationStatus:record.authoriserNotificationStatus||"NOT_SENT",retry:retrying,signingMode:"PARALLEL"});
      await saveRecord(record);
      return {id,status:record.status,signers:deliveries,ownerCollectionLinkStatus:record.ownerCollectionLinkStatus,authoriserNotificationStatus:record.authoriserNotificationStatus,signingMode:"PARALLEL"};
    },
    async openSigner({id,signerId,token,user}) {
      const record=await getRecord(id),row=record.signers.find(item=>item.signerId===String(signerId));
      if(!row||row.invitationStatus!=="SENT"||user?.emailVerified!==true||clean(user?.email).toLowerCase()!==String(row.email||"").toLowerCase())throw fail("This signer invitation is unavailable to this account.",403,"PAYMENT_SHEET_SIGNER_IDENTITY_FORBIDDEN");
      if(row.emailHash&&await sha256Hex(new TextEncoder().encode(clean(row.email).toLowerCase()))!==String(row.emailHash))throw fail("The invitation recipient no longer matches the email address recorded when the link was issued.",403,"PAYMENT_SHEET_SIGNER_IDENTITY_FORBIDDEN");
      if(["SIGNED","PAID"].includes(String(row.status)))throw fail("This payment row has already been signed. Signed document copies are available only to the document owner, never to a signer.",409,"PAYMENT_SHEET_SIGNER_ALREADY_SIGNED");
      const invitationExpiry=Date.parse(String(row.paymentInvitationExpiresAt||""));
      if(!Number.isFinite(invitationExpiry)||invitationExpiry<=now().getTime())throw fail("This payment-sheet invitation has expired or has no expiry. Contact the document owner for a new invitation.",410,"PAYMENT_SHEET_INVITATION_EXPIRED");
      const inspected=await inspectEmailSigningLink({token,envelope:{id,status:"InProgress"},signer:{id:row.signerId,status:row.status,identityType:"email-link",tokenHash:row.tokenHash,emailLinkStatus:row.emailLinkStatus,paymentInvitationExpiresAt:row.paymentInvitationExpiresAt,emailLinkTokenHistory:row.emailLinkTokenHistory||[]},now:now()});
      if(!inspected.ok)throw fail("This signer invitation is unavailable.",401,"PAYMENT_SHEET_SIGNER_LINK_INVALID");
      if(row.uid&&String(row.uid)!==String(user.uid))throw fail("This signer invitation is bound to another account.",403,"PAYMENT_SHEET_SIGNER_IDENTITY_FORBIDDEN");
      row.uid=String(user.uid);
      const session=createFreshSigningSession({envelopeId:id,signerId:row.signerId});
      const sessionHash=await sha256Hex(session.secret),expiresAt=new Date(now().getTime()+15*60*1000).toISOString();
      row.emailLinkStatus="opened";
      row.emailLinkSessions=[...(row.emailLinkSessions||[]).filter(item=>item.status==="active"),{tokenHash:sessionHash,status:"active",createdAt:now().toISOString(),expiresAt}];
      row.sessionTokenHash=sessionHash;row.sessionExpiresAt=expiresAt;
      await appendAudit(record,{event:"PAYMENT_SIGNER_EMAIL_VERIFIED",actorUid:String(user.uid),signerId:row.signerId,at:now().toISOString()});
      await saveRecord(record);
      const particulars=row.particularsCiphertext?await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}):null;
      return {ok:true,id,signer:{signerId:row.signerId,name:row.signerName,status:row.status,signatureField:row.signatureField,amount:row.amount,dailyAmount:row.dailyAmount,days:row.days,currency:row.currency,paymentMethod:row.paymentMethod,particularsMode:row.particularsMode,particulars,particularsVersion:Number(row.particularsVersion||0),particularsReady:Boolean(row.particularsCiphertext),sessionToken:session.token,sessionExpiresAt:expiresAt}};
    },
    async signerCopyForSession({id,signerId,sessionToken,user}) {
      const record=await getRecord(id),row=record.signers.find(item=>item.signerId===String(signerId));
      if(["SIGNED","PAID"].includes(String(row?.status)))throw fail("A signer cannot retrieve a payment-sheet PDF after signing.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      const parts=String(sessionToken||"").split(".");
      const valid=parts.length===3&&parts[0]===id&&parts[1]===String(signerId)&&await sha256Hex(parts[2])===String(row?.sessionTokenHash||"");
      if(!row||!valid||Date.parse(String(row.sessionExpiresAt||""))<=now().getTime()||row.sessionTokenHash===null||String(row.uid||"")!==String(user?.uid||"")||user?.emailVerified!==true||clean(user?.email).toLowerCase()!==String(row.email||"").toLowerCase())throw fail("This signer copy is unavailable to this verified session.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      const asset=record.signerCopies.find(item=>item.signerId===row.signerId);
      if(!asset||asset.originalHash!==record.originalHash)throw fail("Signer-copy source hash binding failed.",409,"PAYMENT_SHEET_HASH_BINDING_FAILED");
      const bytes=await privateGet(asset.storageId);
      if(await sha256Hex(bytes)!==asset.copyHash)throw fail("Signer-copy integrity check failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
      await appendReadAudit(record,{event:"PAYMENT_SIGNER_MASKED_COPY_READ",actorOffice:"ASSIGNED_SIGNER",actorUid:user?.uid,capacity:"VERIFIED_SIGNER"});
      return {bytes,hash:asset.copyHash};
    },
    async signPaymentRow({id,signerId,sessionToken,signature,consent,confirmParticulars=false,particularsVersion,user,sendOwnerNotice,appUrl}) {
      if(consent!==true)throw fail("Consent to sign electronically is required.",400,"PAYMENT_SHEET_SIGN_CONSENT_REQUIRED");
      if(confirmParticulars!==true)throw fail("Confirm that your payment particulars are correct before signing.",400,"PAYMENT_SHEET_PARTICULARS_CONFIRMATION_REQUIRED");
      const record=await getRecord(id),index=record.signers.findIndex(item=>item.signerId===String(signerId));
      if(index<0)throw fail("Signer assignment not found.",404,"PAYMENT_SHEET_SIGNER_NOT_FOUND");
      const row=record.signers[index],parts=String(sessionToken||"").split(".");
      const valid=parts.length===3&&parts[0]===id&&parts[1]===String(signerId)&&await sha256Hex(parts[2])===String(row.sessionTokenHash||"");
      if(!valid||Date.parse(String(row.sessionExpiresAt||""))<=now().getTime()||String(row.uid||"")!==String(user?.uid||"")||user?.emailVerified!==true||clean(user?.email).toLowerCase()!==String(row.email||"").toLowerCase())throw fail("An active verified signer session is required.",403,"PAYMENT_SHEET_SIGN_SESSION_FORBIDDEN");
      if(row.status==="SIGNED")return {ok:true,idempotent:true,status:"SIGNED"};
      if(!["PENDING","RESIGN_REQUIRED"].includes(String(row.status)))throw fail("This signer row is not awaiting a signature.",409,"PAYMENT_SHEET_SIGN_STATE");
      if(!row.particularsCiphertext)throw fail("Payment particulars must be entered before signing.",409,"PAYMENT_SHEET_PARTICULARS_REQUIRED");
      if(Number(particularsVersion)!==Number(row.particularsVersion||0))throw fail("Payment particulars changed. Refresh and review them again before signing.",409,"PAYMENT_PARTICULARS_CHANGED");
      const checked=await validateSignatureInput(signature),paymentParticulars=await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}),signedName=clean(paymentParticulars.accountName||paymentParticulars.registeredName).slice(0,80),signedDate=now().toISOString().slice(0,10),asset=record.signerCopies.find(item=>item.signerId===row.signerId);
      if(!asset)throw fail("The private signer PDF is unavailable.",404,"PAYMENT_SHEET_ASSET_NOT_FOUND");
      const source=await privateGet(asset.storageId);
      if(await sha256Hex(source)!==asset.copyHash)throw fail("Signer-copy integrity check failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
      const pdf=stripPaymentPdfMetadata(await PDFDocument.load(source,{updateMetadata:false})),field=row.signatureField,page=pdf.getPages()[Number(field?.page||1)-1];
      if(!page)throw fail("The signature field references a missing page.",422,"PAYMENT_SHEET_SIGNATURE_FIELD_INVALID");
      const crop=page.getCropBox(),x=Number(field.x)*crop.width/100+crop.x,y=crop.y+crop.height-(Number(field.y)+Number(field.height))*crop.height/100,w=Number(field.width)*crop.width/100,h=Number(field.height)*crop.height/100;
      if(checked.type==="drawn"){
        const raw=checked.value.slice("data:image/png;base64,".length),bytes=Uint8Array.from(atob(raw),character=>character.charCodeAt(0)),image=await pdf.embedPng(bytes),scale=Math.min(w/image.width,h/image.height),width=image.width*scale,height=image.height*scale;
        page.drawImage(image,{x:x+(w-width)/2,y:y+(h-height)/2,width,height});
      }else{
        const font=await pdf.embedFont(StandardFonts.HelveticaOblique),size=Math.max(7,Math.min(18,h*0.6));
        page.drawText(checked.value,{x,y:y+Math.max(1,(h-size)/2),size,font,maxWidth:w,color:rgb(0,0,0)});
      }
      const textFont=await pdf.embedFont(StandardFonts.Helvetica);
      const drawTextField=(targetField,value)=>{if(!targetField||!String(value||"").trim())return;const box=page.getCropBox(),tx=Number(targetField.x)*box.width/100+box.x,ty=box.y+box.height-(Number(targetField.y)+Number(targetField.height))*box.height/100,tw=Number(targetField.width)*box.width/100,th=Number(targetField.height)*box.height/100,size=Math.max(6,Math.min(9,th*.72));page.drawText(String(value).slice(0,80),{x:tx,y:ty+Math.max(1,(th-size)/2),size,font:textFont,maxWidth:tw,color:rgb(0,0,0)});};
      drawTextField(row.nameField,signedName);drawTextField(row.dateField,signedDate);
      stripPaymentPdfMetadata(pdf);
      const signedBytes=new Uint8Array(await pdf.save({useObjectStreams:false,addDefaultPage:false,updateMetadata:false}));
      if(signedBytes.length>15*1024*1024)throw fail("Signed payment-sheet copy exceeds the 15 MB limit.",413,"PAYMENT_SHEET_SIGNED_COPY_TOO_LARGE");
      const signedHash=await sha256Hex(signedBytes),at=now().toISOString(),signaturePayload=new TextEncoder().encode(JSON.stringify({type:checked.type,value:checked.value,signerName:signedName,signedDate}));
      const previousCompiledStorageId=record.compiledSheetStorageId||null;
      const previousRequesterPaymentDetailsStorageId=row.requesterPaymentDetailsStorageId||null;
      let signedStorageId=null,signatureStorageId=null,requesterPaymentDetailsStorageId=null,requesterPaymentDetailsHash=null,compiled=null;
      try{
        signedStorageId=await privatePut("payment-sheets/"+id+"/signers/"+row.signerId+"/signed.pdf",signedBytes);
        const requesterPaymentDetailsBytes=await createRequesterPaymentDetailsPdf({record,row,particulars:paymentParticulars});
        requesterPaymentDetailsStorageId=await privatePut("payment-sheets/"+id+"/signers/"+row.signerId+"/requester-payment-details.pdf",requesterPaymentDetailsBytes);
        requesterPaymentDetailsHash=await sha256Hex(requesterPaymentDetailsBytes);
        signatureStorageId=await privatePut("payment-sheets/"+id+"/signers/"+row.signerId+"/signature.json",signaturePayload,"application/json");
        Object.assign(row,markEmailSignerSigned(row,at),{
          status:"SIGNED",workflowStatus:"SIGNED",confirmed:true,signedAt:at,signerName:signedName,signatureType:checked.type,
          signatureHash:await sha256Hex(checked.value),signedHash,signedStorageId,signatureStorageId,
          requesterPaymentDetailsStorageId,requesterPaymentDetailsHash,
          sessionTokenHash:null,sessionExpiresAt:null
        });
        record.status=record.signers.every(item=>item.status==="SIGNED"||item.status==="PAID")?"SIGNED":"IN_PROGRESS";
        const rebuildCompiledFromSource=row.status==="SIGNED"&&record.signers[index].signatureHistory?.length>0;
        compiled=await buildCompiledSheet(record,rebuildCompiledFromSource?{}:{baseStorageId:previousCompiledStorageId||record.originalStorageId,signerIds:[row.signerId]});
        record.compiledSheetStorageId=compiled.storageId;record.compiledSheetHash=compiled.hash;record.compiledSheetUpdatedAt=at;
        await appendAudit(record,{event:"PAYMENT_SIGNER_SIGNED",actorUid:String(user.uid),signerId:row.signerId,at,signedHash,compiledSheetHash:compiled.hash});
        await saveRecord(record);
        if(previousCompiledStorageId&&previousCompiledStorageId!==compiled.storageId){try{await storage.delete?.(previousCompiledStorageId);}catch{/* A committed signing operation must not be rolled back by best-effort stale-snapshot cleanup. */}}
        if(previousRequesterPaymentDetailsStorageId&&previousRequesterPaymentDetailsStorageId!==requesterPaymentDetailsStorageId){try{await storage.delete?.(previousRequesterPaymentDetailsStorageId);}catch{/* Retain the committed signing state if stale detail cleanup fails. */}}
      }catch(error){
        for(const storageId of [signedStorageId,signatureStorageId,requesterPaymentDetailsStorageId,compiled?.storageId].filter(Boolean))await storage.delete?.(storageId).catch?.(()=>{});
        throw error;
      }
      let notificationStatus="NOT_CONFIGURED";
      if(typeof sendOwnerNotice==="function"){
        const link=String(appUrl||"").replace(/\/$/,"")+"/?emailSignToken="+encodeURIComponent("irpa-payment-owner."+id);
        try{const sent=await sendOwnerNotice({email:record.requesterEmail||record.ownerCollectionEmail,link,kind:"requester-notice"});if(sent?.accepted!==true)throw new Error("Requester notification was not accepted by SMTP.");notificationStatus="SENT";await appendAudit(record,{event:"PAYMENT_REQUESTER_NOTIFIED",actorUid:String(user.uid),signerId:row.signerId,at:now().toISOString()});}
        catch(error){notificationStatus="FAILED";await appendAudit(record,{event:"PAYMENT_REQUESTER_NOTIFICATION_FAILED",actorUid:String(user.uid),signerId:row.signerId,at:now().toISOString(),code:String(error?.code||"MAIL_DELIVERY_FAILED")});}
      }
      if(notificationStatus!=="NOT_CONFIGURED")await saveRecord(record);
      return {ok:true,status:row.status,allSigned:record.status==="SIGNED",signedAt:at,notificationStatus,compiledSheetHash:record.compiledSheetHash};
    },
    async requesterSignedDocument({id,signerId,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid))throw fail("Only the requester may retrieve a signed payment document.",403,"PAYMENT_REQUESTER_SIGNED_DOCUMENT_FORBIDDEN");
      const row=record.signers.find(item=>item.signerId===String(signerId));
      if(!row||row.status!=="SIGNED"&&row.status!=="PAID"||!row.signedStorageId)throw fail("The signed payment document is not available.",404,"PAYMENT_REQUESTER_SIGNED_DOCUMENT_UNAVAILABLE");
      const bytes=await privateGet(row.signedStorageId);
      if(await sha256Hex(bytes)!==String(row.signedHash||""))throw fail("The signed payment document failed its integrity check.",409,"PAYMENT_REQUESTER_SIGNED_DOCUMENT_HASH_MISMATCH");
      await appendReadAudit(record,{event:"PAYMENT_REQUESTER_SIGNED_DOCUMENT_READ",actorOffice:"REQUESTER",actorUid:actor?.uid,capacity:"REQUESTER"});
      return {bytes,hash:row.signedHash,signerId:row.signerId};
    },
    async requesterPaymentDetailsDocument({id,signerId,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid))throw fail("Only the requester may retrieve payment particulars.",403,"PAYMENT_REQUESTER_PAYMENT_DETAILS_FORBIDDEN");
      const row=record.signers.find(item=>item.signerId===String(signerId));
      if(!row||!["SIGNED","PAID"].includes(String(row.status))||row.confirmed!==true||row.flagged===true||!row.requesterPaymentDetailsStorageId)throw fail("The Gateway payment particulars document is not available until the signer has signed and confirmed the details.",404,"PAYMENT_REQUESTER_PAYMENT_DETAILS_UNAVAILABLE");
      const bytes=await privateGet(row.requesterPaymentDetailsStorageId);
      if(await sha256Hex(bytes)!==String(row.requesterPaymentDetailsHash||""))throw fail("The Gateway payment particulars document failed its integrity check.",409,"PAYMENT_REQUESTER_PAYMENT_DETAILS_HASH_MISMATCH");
      await appendReadAudit(record,{event:"PAYMENT_REQUESTER_PAYMENT_DETAILS_DOCUMENT_READ",actorOffice:"REQUESTER",actorUid:actor?.uid,capacity:"REQUESTER"});
      return {bytes,hash:row.requesterPaymentDetailsHash,signerId:row.signerId};
    },
    async getFullSheetAsset({id,user,ownerSessionToken="",oversightRole=null,asset="compiled"}) {
      const record=await getRecord(id);
      const verifiedEmail=user?.emailVerified===true?clean(user?.email).toLowerCase():"";
      const assignedSigner=(record.signers||[]).some(row=>
        (Boolean(user?.uid)&&String(row.uid||"")===String(user.uid))||
        (Boolean(verifiedEmail)&&clean(row.email).toLowerCase()===verifiedEmail)
      );
      const requester=String(user?.uid||"")===String(record.requesterUid)||String(user?.uid||"")===String(record.documentOwnerUid);
      if(assignedSigner&&!requester)throw fail("Assigned signers cannot retrieve the original source or requester-compiled full payment sheet.",403,"PAYMENT_SHEET_SIGNER_FULL_DOCUMENT_FORBIDDEN");
      const owner=await ownerSessionValid(record,ownerSessionToken,user);
      const oversight=["Executive Director","Director Internal Oversight"].includes(String(oversightRole||""));
      if(!requester&&!owner&&!oversight)throw fail("Full payment-sheet access is restricted to the requester, document owner, Executive Director and Director Internal Oversight.",403,"PAYMENT_SHEET_FULL_ACCESS_FORBIDDEN");
      const source=asset==="source",storageId=source?record.originalStorageId:(record.compiledSheetStorageId||record.originalStorageId);
      const bytes=await privateGet(storageId),hash=source?record.originalHash:(record.compiledSheetHash||record.originalHash);
      if(await sha256Hex(bytes)!==String(hash||""))throw fail("The requester payment-sheet PDF failed its integrity check.",409,"PAYMENT_SHEET_COMPILED_HASH_MISMATCH");
      await appendReadAudit(record,{event:source?"PAYMENT_SOURCE_PDF_READ":"PAYMENT_FULL_SHEET_PDF_READ",actorOffice:oversight?oversightRole:"Document Owner",actorUid:user?.uid,capacity:oversight?oversightRole:"DOCUMENT_OWNER"});
      return {bytes,hash,originalHash:record.originalHash,compiled:!source,updatedAt:record.compiledSheetUpdatedAt||null};
    },
    async oversightOverview({id,user,oversightRole}) {
      if(!["Executive Director","Director Internal Oversight"].includes(String(oversightRole||"")))throw fail("Executive Director or Director Internal Oversight authority is required.",403,"PAYMENT_SHEET_OVERSIGHT_FORBIDDEN");
      const record=await getRecord(id);
      await appendReadAudit(record,{event:"PAYMENT_FULL_SHEET_OVERSIGHT_READ",actorOffice:oversightRole,actorUid:user?.uid,capacity:oversightRole});
      return {ok:true,id:record.id,title:record.title,period:record.period,status:record.status,role:oversightRole,rows:record.signers.map(row=>({signerId:row.signerId,signerName:row.signerName,status:row.status,paymentMethod:METHODS.has(clean(row.paymentMethod).toLowerCase())?clean(row.paymentMethod).toLowerCase():null,methodAssignmentAvailable:row.status==="PENDING"&&!clean(row.paymentMethod)&&!row.particularsCiphertext,signedAt:row.signedAt||null,paidAt:row.paidAt||null})),comments:(record.audit||[]).filter(event=>event.event==="PAYMENT_DIO_COMMENT_ADDED").map(event=>({actorUid:event.actorUid,at:event.at,comment:event.comment}))};
    },
    async appendOversightComment({id,actor,oversightRole,comment}) {
      if(String(oversightRole||"")!=="Director Internal Oversight")throw fail("Only the Director of Internal Oversight may append oversight comments.",403,"PAYMENT_SHEET_COMMENT_FORBIDDEN");
      const value=clean(comment);
      if(!value||value.length>2000)throw fail("Oversight comments must contain between 1 and 2,000 characters.",422,"PAYMENT_SHEET_COMMENT_INVALID");
      const record=await getRecord(id),at=now().toISOString();
      await appendAudit(record,{event:"PAYMENT_DIO_COMMENT_ADDED",actorUid:String(actor?.uid||""),actorRole:"Director Internal Oversight",at,comment:value});
      await saveRecord(record);
      return {ok:true,at,comment:value,appendOnly:true};
    },
    async cleanupTrial({id,actor}) {
      const record=await getRecord(id);
      if(await actualDataGateOpen())throw fail("TRIAL cleanup is blocked while the Gateway actual-data gate is open.",403,"PAYMENT_SHEET_TRIAL_CLEANUP_ACTUAL_GATE_OPEN");
      if(record.recordOrigin!=="TRIAL"||record.environment!=="TRIAL"||record.trialData!==true||record.fixture!==true||!String(record.fixtureRunId||""))throw fail("Only fully marked TRIAL fixtures may be cleaned by this route.",403,"PAYMENT_SHEET_TRIAL_CLEANUP_FORBIDDEN");
      if(String(actor?.uid||"")!==String(record.requesterUid||"")||String(actor?.uid||"")!==String(record.documentOwnerUid||""))throw fail("Only the authenticated document owner may clean this TRIAL record.",403,"PAYMENT_SHEET_TRIAL_CLEANUP_OWNER_REQUIRED");
      await meta.create("paymentSheets_audit",crypto.randomUUID(),{paymentSheetId:record.id,...provenanceFields(record),event:"PAYMENT_SHEET_TRIAL_CLEANUP_REQUESTED",actorOffice:"Document Owner",actorUid:String(actor.uid),capacity:"DOCUMENT_OWNER",at:now().toISOString()});
      const storageIds=new Set([record.originalStorageId,record.compiledSheetStorageId,...(record.signerCopies||[]).map(item=>item.storageId),...(record.signers||[]).flatMap(row=>[row.signedStorageId,row.signatureStorageId,row.requesterPaymentDetailsStorageId,...(row.signatureHistory||[]).flatMap(item=>[item.signedStorageId,item.signatureStorageId,item.requesterPaymentDetailsStorageId])])].filter(Boolean));
      if(storageIds.size&&typeof storage.delete!=="function")throw fail("TRIAL storage cleanup is unavailable; payment-sheet metadata has been preserved.",503,"PAYMENT_SHEET_TRIAL_CLEANUP_STORAGE_UNAVAILABLE");
      for(const storageId of storageIds)await storage.delete(storageId);
      if(typeof meta.delete!=="function")throw fail("TRIAL record metadata deletion is unavailable; record remains for owner cleanup.",503,"PAYMENT_SHEET_TRIAL_CLEANUP_UNAVAILABLE");
      await meta.delete("paymentSheets",id);
      await meta.create("paymentSheets_audit",crypto.randomUUID(),{paymentSheetId:record.id,...provenanceFields(record),event:"PAYMENT_SHEET_TRIAL_CLEANED",actorOffice:"Document Owner",actorUid:String(actor.uid),capacity:"DOCUMENT_OWNER",at:now().toISOString()});
      return {ok:true,id,status:"TRIAL_CLEANED",deletedStorageObjects:storageIds.size,auditRetained:true};
    },
    async authorisationOverview({id,actor,appUrl,sendLink}) {
      const record=await getRecord(id);
      const authoriser=await refreshAuthoriser(record,{appUrl,sendLink});
      const current=await revalidateCurrentAuthoriser(record,actor);
      if(String(current.uid)!==String(authoriser.uid))throw fail("The currently assigned AUTHORISER changed; refresh the assignment before deciding.",409,"PAYMENT_SHEET_AUTHORISER_CHANGED");
      await appendReadAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_READ",actorOffice:authoriser.authorityRole,actorUid:actor?.uid,capacity:"AUTHORISER"});
      const rows=[];
      for(const row of record.signers||[]){
        const particulars=row.particularsCiphertext?await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}):{};
        rows.push({signerId:row.signerId,signerName:row.signerName,email:row.email,status:row.status,workflowStatus:row.workflowStatus||row.status,authorisationStatus:row.authorisationStatus||"PENDING",signedAt:row.signedAt||null,amount:row.amount,currency:row.currency,dailyAmount:row.dailyAmount,days:row.days,paymentMethod:row.paymentMethod,particulars,confirmed:row.confirmed===true,flagged:row.flagged===true,mobileNumberVerified:row.mobileNumberVerified===true,authorisedAt:row.authorisedAt||null,authorisedByName:row.authorisedByName||null,rejectionReason:row.rejectionReason||null});
      }
      return {ok:true,id,title:record.title,period:record.period,status:record.status,authoriser:{uid:authoriser.uid,displayName:authoriser.displayName,authorityRole:authoriser.authorityRole,delegated:authoriser.delegated},rows};
    },
    async decideAuthorisation({id,signerId,actor,decision,rejectionReason,appUrl,sendLink}) {
      const record=await getRecord(id);
      const authoriser=await refreshAuthoriser(record,{appUrl,sendLink});
      const current=await revalidateCurrentAuthoriser(record,actor);
      if(String(current.uid)!==String(authoriser.uid))throw fail("The currently assigned AUTHORISER changed; refresh the assignment before deciding.",409,"PAYMENT_SHEET_AUTHORISER_CHANGED");
      const row=record.signers.find(item=>String(item.signerId)===String(signerId));
      if(!row)throw fail("Payment signer row not found.",404,"PAYMENT_SHEET_SIGNER_NOT_FOUND");
      if(row.uid&&String(row.uid)===String(actor?.uid||""))throw fail("A payee cannot authorise or reject their own payment row.",403,"PAYMENT_SHEET_SIGNER_SELF_AUTHORISATION");
      const choice=String(decision||"").trim().toUpperCase(),reason=String(rejectionReason||"").trim();
      if(!["AUTHORISED","REJECTED"].includes(choice))throw fail("Select AUTHORISED or REJECTED.",422,"PAYMENT_SHEET_AUTHORISATION_DECISION_INVALID");
      const existing=String(row.authorisationStatus||"PENDING");
      if(existing!=="PENDING"){
        if(existing===choice&&choice==="AUTHORISED")return {ok:true,idempotent:true,authorisationStatus:choice,authorisedAt:row.authorisedAt};
        if(existing===choice&&choice==="REJECTED"&&reason===String(row.rejectionReason||""))return {ok:true,idempotent:true,authorisationStatus:choice,rejectedAt:row.rejectedAt};
        throw fail("A payment-row decision is final. Create a corrected payment sheet for a new decision.",409,"PAYMENT_SHEET_AUTHORISATION_FINAL");
      }
      if(String(row.status)!=="SIGNED"||row.confirmed!==true)throw fail("A payment row must be signed and confirmed before authorisation or rejection.",409,"PAYMENT_SHEET_SIGNING_INCOMPLETE");
      if(choice==="AUTHORISED"&&row.flagged===true)throw fail("A flagged payment row cannot be authorised for payment.",409,"PAYMENT_SHEET_FLAGGED_ROW");
      if(choice==="AUTHORISED"&&row.paymentMethod==="mobile_money"&&row.mobileNumberVerified!==true)throw fail("Mobile-money particulars must be verified before authorisation.",409,"PAYMENT_SHEET_MOBILE_VERIFICATION_REQUIRED");
      if(choice==="REJECTED"&&(reason.length<5||reason.length>1000))throw fail("A rejection reason between 5 and 1,000 characters is required.",422,"PAYMENT_SHEET_REJECTION_REASON_REQUIRED");
      const at=now().toISOString();
      row.authorisationStatus=choice;row.workflowStatus=choice;row.authorisedByUid=String(actor.uid);row.authorisedByName=String(current.displayName||actor.email||actor.uid);row.authorisedByRole=String(current.authorityRole||"");row.authoriserDelegated=current.delegated===true;row.authoriserDelegationId=current.delegationId||null;row.authoriserRuleVersion=current.ruleVersion||null;row.authorisedAt=choice==="AUTHORISED"?at:null;row.rejectedAt=choice==="REJECTED"?at:null;row.rejectionReason=choice==="REJECTED"?reason:"";
      record.authorisationStatus=record.signers.every(item=>["AUTHORISED","REJECTED"].includes(String(item.authorisationStatus||"PENDING")))?(record.signers.some(item=>item.authorisationStatus==="REJECTED")?"REJECTED":"AUTHORISED"):"PENDING_AUTHORISATION";
      await appendAudit(record,{event:choice==="AUTHORISED"?"PAYMENT_ROW_AUTHORISED":"PAYMENT_ROW_REJECTED",actorUid:String(actor.uid),authoriserUid:String(actor.uid),authorityRole:current.authorityRole,delegated:current.delegated===true,delegationId:current.delegationId||null,ruleVersion:current.ruleVersion||null,signerId:String(row.signerId),reason:choice==="REJECTED"?reason:null,at});
      await saveRecord(record);
      return {ok:true,authorisationStatus:choice,workflowStatus:row.workflowStatus,authorisedAt:row.authorisedAt,rejectedAt:row.rejectedAt,rejectionReason:row.rejectionReason};
    },
    async assignFinanceAttendant({id,actor,financeAttendantUid}) {
      const record=await getRecord(id);
      const isOwner=String(actor?.uid||"")===String(record.requesterUid||record.documentOwnerUid||"");
      const isEd=!isOwner&&await isPaymentSheetExecutiveDirector(actor);
      if(!isOwner&&!isEd)throw fail("Only the document owner or the verified Executive Director may assign the Finance attendant.",403,"PAYMENT_SHEET_FINANCE_ATTENDANT_ASSIGNMENT_FORBIDDEN");
      const attendant=await resolveCurrentFinanceAttendant(financeAttendantUid);
      const previous=String(record.financeAttendantUid||"");
      record.financeAttendantUid=attendant.uid;record.financeAttendant=attendant;
      record.financeAttendantAssignedByUid=String(actor.uid);record.financeAttendantAssignedAt=now().toISOString();
      await appendAudit(record,{event:"PAYMENT_SHEET_FINANCE_ATTENDANT_ASSIGNED",actorUid:String(actor.uid),assignedUid:attendant.uid,sourceCollection:attendant.sourceCollection,sourceRecordId:attendant.sourceRecordId,engagementType:attendant.engagementType,previousUid:previous||null,at:record.financeAttendantAssignedAt});
      await saveRecord(record);
      return {ok:true,financeAttendant:{uid:attendant.uid,displayName:attendant.displayName,sourceCollection:attendant.sourceCollection,engagementType:attendant.engagementType},assignedByUid:String(actor.uid)};
    },
    async requesterOverview({id,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid))throw fail("Only the authenticated payer may manage payment rows.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      await appendReadAudit(record,{event:"PAYMENT_FULL_SHEET_REQUESTER_READ",actorOffice:"Document Owner",actorUid:actor?.uid,capacity:"REQUESTER"});
      const rows=[];
      for(const row of record.signers){
        const particulars=row.particularsCiphertext?await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}):{};
        rows.push({signerId:row.signerId,signerName:row.signerName,status:row.status,workflowStatus:row.workflowStatus||row.status,authorisationStatus:row.authorisationStatus||"PENDING",authorisedAt:row.authorisedAt||null,authorisedByName:row.authorisedByName||null,rejectionReason:row.rejectionReason||null,signedAt:row.signedAt||null,requesterSignedDocumentAvailable:Boolean(row.signedStorageId&&["SIGNED","PAID"].includes(row.status)),requesterPaymentDetailsAvailable:Boolean(row.requesterPaymentDetailsStorageId&&["SIGNED","PAID"].includes(row.status)&&row.confirmed===true&&!row.flagged),amount:row.amount,currency:row.currency,paymentMethod:row.paymentMethod,particularsMode:row.particularsMode,particulars,mobileNumberVerified:row.mobileNumberVerified===true,mobileVerifiedAt:row.mobileVerifiedAt||null,paidAt:row.paidAt||null,paidByUid:row.paidByUid||null,flagged:row.flagged===true,confirmed:row.confirmed===true});
      }
      return {ok:true,id:record.id,title:record.title,period:record.period,status:record.status,authoriser:record.authoriser?{displayName:record.authoriser.displayName,authorityRole:record.authoriser.authorityRole,delegated:record.authoriser.delegated}:null,termsAcceptedAt:record.termsAcceptedAt||null,rows};
    },
    async setRequesterPaymentMethod({id,signerId,paymentMethod,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid||""))throw fail("Only the authenticated requester/payer may set a payee payment method.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      if(!record.ownerCollectionEmail||record.confidentialityDeclaration?.accepted!==true)throw fail("This payment-sheet record does not support structured requester method assignment.",403,"PAYMENT_SHEET_METHOD_ASSIGNMENT_UNAVAILABLE");
      const row=record.signers.find(item=>String(item.signerId)===String(signerId));
      if(!row)throw fail("The payee row was not found.",404,"PAYMENT_SHEET_SIGNER_NOT_FOUND");
      const method=clean(paymentMethod).toLowerCase();
      if(!METHODS.has(method))throw fail("The payer must select bank transfer or mobile money.",422,"PAYMENT_SHEET_PAYMENT_METHOD_INVALID");
      if(["SIGNED","PAID"].includes(String(row.status))||row.signedStorageId||row.signatureStorageId)throw fail("A signed or paid payee row cannot have its payment method changed.",409,"PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
      if(row.particularsCiphertext||Number(row.particularsVersion||0)>0)throw fail("The payee has already submitted receiving particulars. Do not change the method on this row; prepare a corrected payment sheet for a new signing record.",409,"PAYMENT_SHEET_PAYMENT_METHOD_PARTICULARS_EXIST");
      const existing=clean(row.paymentMethod).toLowerCase();
      if(existing){
        if(existing===method)return {ok:true,signerId:row.signerId,paymentMethod:existing,unchanged:true};
        throw fail("The payer-selected payment method is locked once assigned.",403,"PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
      }
      row.paymentMethod=method;
      record.paymentMethod=record.signers.every(item=>METHODS.has(clean(item.paymentMethod).toLowerCase()))?"requester_selected_per_payee":"requester_selection_pending";
      record.audit=Array.isArray(record.audit)?record.audit:[];
      await appendAudit(record,{event:"PAYMENT_SHEET_REQUESTER_METHOD_ASSIGNED",actorUid:String(actor.uid),signerId:String(row.signerId),paymentMethod:method,at:now().toISOString()});
      await saveRecord(record);
      return {ok:true,signerId:row.signerId,paymentMethod:method,allPayeeMethodsAssigned:record.paymentMethod==="requester_selected_per_payee"};
    },
    async ownerCollection({id,token,user}) {
      const record=await getRecord(id);
      if(record.ownerCollectionLinkStatus!=="SENT"||user?.emailVerified!==true||clean(user?.email).toLowerCase()!==String(record.ownerCollectionEmail||"").toLowerCase())throw fail("The owner collection link is unavailable to this verified account.",403,"PAYMENT_SHEET_OWNER_COLLECTION_FORBIDDEN");
      let sessionToken=String(token||"");
      const startingSession=!sessionToken;
      if(sessionToken){
        const valid=await sha256Hex(sessionToken)===String(record.ownerCollectionSessionHash||"")&&String(record.ownerCollectionSessionUid||"")===String(user.uid||"")&&Date.parse(String(record.ownerCollectionSessionExpiresAt||""))>now().getTime();
        if(!valid)throw fail("The owner collection session has expired. Reopen the emailed link and verify your email again.",401,"PAYMENT_SHEET_OWNER_SESSION_EXPIRED");
      }else{
        sessionToken=randomHex(32);
        record.ownerCollectionSessionHash=await sha256Hex(sessionToken);
        record.ownerCollectionSessionUid=String(user.uid);
        record.ownerCollectionSessionExpiresAt=new Date(now().getTime()+15*60*1000).toISOString();
      }
      if(startingSession){
        await appendAudit(record,{event:"PAYMENT_OWNER_COLLECTION_SESSION_STARTED",actorUid:String(user.uid),at:now().toISOString()});
        await saveRecord(record);
      }
      await appendReadAudit(record,{event:"PAYMENT_FULL_SHEET_OWNER_COLLECTION_READ",actorOffice:"Document Owner",actorUid:user?.uid,capacity:"DOCUMENT_OWNER"});
      return {ok:true,id,title:record.title,period:record.period,status:record.status,sessionToken,sessionExpiresAt:record.ownerCollectionSessionExpiresAt,sourceHash:record.originalHash,compiledSheetHash:record.compiledSheetHash||record.originalHash,compiledUpdatedAt:record.compiledSheetUpdatedAt||null,rows:record.signers.map(row=>({signerId:row.signerId,signerName:row.signerName,status:row.status,workflowStatus:row.workflowStatus||row.status,authorisationStatus:row.authorisationStatus||"PENDING",rejectionReason:row.rejectionReason||null,signedAt:row.signedAt||null,paidAt:row.paidAt||null}))};
    },
    async createStructured({input,requester}) {
      if(!requester?.uid||String(requester.uid)!==String(input?.requesterUid))throw fail("Requester identity mismatch.",403);
      if(input?.documentType!=="PAYMENT_SHEET")throw fail("Payment-sheet workflow must be explicitly selected.",422,"PAYMENT_SHEET_TYPE_REQUIRED");
      const declaration=input?.confidentialityDeclaration,requiredDeclarationText="I confirm that this is an authorised confidential payment sheet. Each signer will receive only their own row and the shared payment-sheet terms.";
      if(declaration?.accepted!==true||declaration.version!=="IRPA-PAYMENT-SHEET-CONFIDENTIALITY-1.0"||declaration.text!==requiredDeclarationText||String(declaration.actorUid||"")!==String(requester.uid)||!Number.isFinite(Date.parse(String(declaration.acceptedAt||""))))throw fail("The authenticated requester must accept the confidential Payment Sheet declaration before creation.",422,"PAYMENT_SHEET_DECLARATION_REQUIRED");
      const declarationRecord={accepted:true,version:declaration.version,text:requiredDeclarationText,acceptedAt:now().toISOString(),actorUid:String(requester.uid)};
      const authoriser=await selectCurrentAuthoriser(requester.uid);
      const financeAttendant=await resolveCurrentFinanceAttendant(input.financeAttendantUid);
      const title=clean(input.title),period=clean(input.period),ownerEmail=clean(input.ownerCollectionEmail).toLowerCase(),ownerEmailConfirmation=clean(input.ownerCollectionEmailConfirmation).toLowerCase();
      if(!["TRIAL","ACTUAL"].includes(String(input.dataMode||"")))throw fail("Select TRIAL or ACTUAL data mode explicitly.",422,"PAYMENT_SHEET_DATA_MODE_REQUIRED");
      const actualOpen=await actualDataGateOpen();
      if(input.dataMode==="ACTUAL"&&(input.actualDataConfirmed!==true||!actualOpen))throw fail("ACTUAL payment-sheet creation is blocked because the explicit confirmation or Gateway ACTUAL-data gate is not satisfied.",403,"PAYMENT_SHEET_ACTUAL_DATA_GATE_CLOSED");
      if(!title||title.length>180||!period||period.length>120)throw fail("A title and payment period are required.",422,"PAYMENT_SHEET_HEADER_REQUIRED");
      if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(ownerEmail)||ownerEmail.length>254)throw fail("A valid owner collection email is required.",422,"PAYMENT_SHEET_OWNER_EMAIL_REQUIRED");
      if(ownerEmailConfirmation!==ownerEmail)throw fail("Confirm the owner collection email before creating and sending the payment sheet.",422,"PAYMENT_SHEET_OWNER_EMAIL_CONFIRMATION_REQUIRED");
      if(!Array.isArray(input.signers)||input.signers.length<1||input.signers.length>10)throw fail("Enter between one and ten payment signers.",422,"PAYMENT_SHEET_SIGNERS_REQUIRED");
      const currency=clean(input.currency||"TZS").toUpperCase();
      if(currency!=="TZS")throw fail("This Payment Sheet is fixed to TZS; one currency is allowed per sheet.",422,"PAYMENT_SHEET_CURRENCY_INVALID");
      const seen=new Set();
      const signers=input.signers.map((item,index)=>{
        const email=clean(item.email).toLowerCase(),days=Number(item.days),paymentMethod=clean(item.paymentMethod).toLowerCase();
        let dailyAmountMinorUnits=Number(item.dailyAmountMinorUnits);
        if(item.dailyAmountMinorUnits===undefined){
          const match=String(item.dailyAmount??"").trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
          dailyAmountMinorUnits=match?Number(match[1])*100+Number((match[2]||"").padEnd(2,"0")):NaN;
        }
        if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)||email.length>254||seen.has(email))throw fail("Each signer must have a unique valid email address.",422,"PAYMENT_SHEET_SIGNER_EMAIL_INVALID");
        if(!METHODS.has(paymentMethod))throw fail("The requester must select bank transfer or mobile money for every payee.",422,"PAYMENT_SHEET_PAYMENT_METHOD_INVALID");
        if(!Number.isSafeInteger(dailyAmountMinorUnits)||dailyAmountMinorUnits<=0||dailyAmountMinorUnits>100000000000||!Number.isInteger(days)||days<1||days>3660)throw fail("Each signer needs a positive daily amount in TZS minor units and a whole number of days.",422,"PAYMENT_SHEET_AMOUNT_INVALID");
        seen.add(email);
        const amountMinorUnits=BigInt(dailyAmountMinorUnits)*BigInt(days);
        if(amountMinorUnits>1000000000000000n)throw fail("Calculated signer total is outside the allowed range.",422,"PAYMENT_SHEET_AMOUNT_INVALID");
        const dailyAmount=dailyAmountMinorUnits/100,amount=Number(amountMinorUnits)/100;
        return {signerId:"row-"+randomHex(12),email,signerName:email,dailyAmount,dailyAmountMinorUnits,days,amount,amountMinorUnits:String(amountMinorUnits),currency,paymentMethod,particularsMode:"signer",status:"PENDING",workflowStatus:"PENDING",authorisationStatus:"PENDING",rejectionReason:"",invitationStatus:"NOT_SENT",confirmed:false,flagged:false,particularsCiphertext:null,particularsVersion:0,signatureField:{page:1,x:44,y:24+index*5.8,width:23,height:4},nameField:{page:1,x:19,y:26+index*5.8,width:28,height:4},dateField:{page:1,x:58,y:26+index*5.8,width:12,height:4}};
      });
      const totalAmountMinorUnits=signers.reduce((sum,row)=>sum+BigInt(row.amountMinorUnits),0n);
      if(totalAmountMinorUnits>1000000000000000n)throw fail("Calculated payment-sheet total is outside the allowed range.",422,"PAYMENT_SHEET_AMOUNT_INVALID");
      const totalAmount=Number(totalAmountMinorUnits)/100;
      const pdf=await PDFDocument.create({updateMetadata:false}),page=pdf.addPage([612,792]),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
      const drawHeader=(target,targetFont,targetBold)=>{target.drawText(title,{x:42,y:744,size:18,font:targetBold});target.drawText("Period: "+period,{x:42,y:718,size:11,font:targetFont});target.drawText("Payment method selected by requester for each payee",{x:42,y:700,size:10,font:targetFont});target.drawText("S/N   Signer email   Daily amount   Days   Total (TZS)",{x:42,y:668,size:9,font:targetBold});target.drawText("Confidential payment declaration: the signer may complete only their own payment particulars and signature.",{x:42,y:642,size:8,font:targetFont});};
      drawHeader(page,font,bold);
      for(let index=0;index<signers.length;index++){
        const row=signers[index],y=604-index*46;
        page.drawText(String(index+1),{x:42,y,size:9,font});
        page.drawText(row.email.slice(0,42),{x:75,y,size:9,font});
        page.drawText(row.dailyAmount.toFixed(2),{x:300,y,size:9,font});
        page.drawText(String(row.days),{x:390,y,size:9,font});
        page.drawText(row.amount.toFixed(2),{x:445,y,size:9,font});
        page.drawText("Method: "+(row.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer"),{x:75,y:y-16,size:8,font});
        page.drawText("Name: ____________________    Signature: ____________________    Date: __________",{x:75,y:y-32,size:8,font});
      }
      const original=new Uint8Array(await pdf.save({useObjectStreams:false,addDefaultPage:false,updateMetadata:false}));
      const originalHash=await sha256Hex(original),id="PAY-"+crypto.randomUUID(),stored=[];
      try{
        const originalStorageId=await privatePut("payment-sheets/"+id+"/requester-original.pdf",original);stored.push(originalStorageId);
        const signerCopies=[];
        for(let index=0;index<signers.length;index++){
          const row=signers[index],copyPdf=await PDFDocument.create({updateMetadata:false}),copyPage=copyPdf.addPage([612,792]),copyFont=await copyPdf.embedFont(StandardFonts.Helvetica),copyBold=await copyPdf.embedFont(StandardFonts.HelveticaBold);
          drawHeader(copyPage,copyFont,copyBold);
          const y=604-index*46;
          copyPage.drawText(String(index+1),{x:42,y,size:9,font:copyFont});
          copyPage.drawText(row.email.slice(0,42),{x:75,y,size:9,font:copyFont});
          copyPage.drawText(row.dailyAmount.toFixed(2),{x:300,y,size:9,font:copyFont});
          copyPage.drawText(String(row.days),{x:390,y,size:9,font:copyFont});
          copyPage.drawText(row.amount.toFixed(2),{x:445,y,size:9,font:copyFont});
          copyPage.drawText("Method: "+(row.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer"),{x:75,y:y-16,size:8,font:copyFont});
          copyPage.drawText("Name: ____________________    Signature: ____________________    Date: __________",{x:75,y:y-32,size:8,font:copyFont});
          const bytes=new Uint8Array(await copyPdf.save({useObjectStreams:false,addDefaultPage:false,updateMetadata:false}));
          const copyHash=await sha256Hex(bytes),storageId=await privatePut("payment-sheets/"+id+"/signers/"+row.signerId+"/private.pdf",bytes);stored.push(storageId);
          signerCopies.push({signerId:row.signerId,storageId,copyHash,originalHash,pageCount:1});
        }
        const record={id,documentType:"PAYMENT_SHEET",...resolvePaymentSheetRecordProvenance({input:{...input,documentType:"PAYMENT_SHEET"},id,actualDataGateOpen:actualOpen}),confidentialityLevel:"L2",confidentialityDeclaration:declarationRecord,title,period,ownerCollectionEmail:ownerEmail,requesterUid:String(requester.uid),documentOwnerUid:String(requester.uid),requesterEmail:clean(requester.email).toLowerCase(),financeAttendantUid:financeAttendant.uid,financeAttendant:financeAttendant,financeAttendantAssignedByUid:String(requester.uid),financeAttendantAssignedAt:now().toISOString(),authoriser,authoriserAssignedAt:now().toISOString(),authoriserNotificationStatus:"NOT_SENT",authorisationStatus:"PENDING",paymentMethod:"requester_selected_per_payee",currency,totalAmount,totalAmountMinorUnits:String(totalAmountMinorUnits),originalHash,originalStorageId,sharedRegions:[],totalsRevealed:false,signingMode:"PARALLEL",status:"PREPARED",termsVersion:null,termsAcceptedAt:null,termsAcceptedByUid:null,createdAt:now().toISOString(),signers,signerCopies,audit:[{event:"PAYMENT_SHEET_CONFIDENTIALITY_DECLARATION_ACCEPTED",actorUid:String(requester.uid),at:declarationRecord.acceptedAt,version:declarationRecord.version},{event:"PAYMENT_SHEET_CREATED_FROM_STRUCTURED_ENTRIES",actorUid:String(requester.uid),at:now().toISOString(),originalHash,signerCount:signers.length}]};
        await meta.create("paymentSheets",id,record);
        return {ok:true,id,status:record.status,totalAmount,totalAmountMinorUnits:String(totalAmountMinorUnits),paymentMethod:"requester_selected_per_payee",currency,originalHash,authoriser:{displayName:authoriser.displayName,authorityRole:authoriser.authorityRole},financeAttendant:{uid:financeAttendant.uid,displayName:financeAttendant.displayName,sourceCollection:financeAttendant.sourceCollection,engagementType:financeAttendant.engagementType},signers:signers.map(row=>({signerId:row.signerId,email:row.email,dailyAmount:row.dailyAmount,dailyAmountMinorUnits:row.dailyAmountMinorUnits,days:row.days,total:row.amount,amountMinorUnits:row.amountMinorUnits,currency:row.currency,paymentMethod:row.paymentMethod,copyHash:signerCopies.find(copy=>copy.signerId===row.signerId).copyHash}))};
      }catch(error){for(const storageId of stored)await storage.delete?.(storageId).catch?.(()=>{});throw error;}
    },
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
        id,documentType:"PAYMENT_SHEET",...resolvePaymentSheetRecordProvenance({input,id,actualDataGateOpen:await actualDataGateOpen()}),confidentialityLevel:"L2",designatedFinanceOffice:String(clean(input.designatedFinanceOffice)||"Finance"),title:config.title,period:config.period,
        requesterUid:requester.uid,documentOwnerUid:String(documentOwnerUid),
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
    async prepareFromRequesterPngPages({input,sourceBytes,requester,preparedPages}) {
      if(!requester?.uid||String(requester.uid)!==String(input?.requesterUid))throw fail("Requester identity mismatch.",403);
      if(String(input?.documentOwnerUid||"")!==String(requester.uid))throw fail("Only the authenticated document owner may prepare this payment sheet.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      const config=validatePreparedPaymentInput(input),original=new Uint8Array(sourceBytes||[]);
      if(!original.length)throw fail("The original source PDF is unavailable.",422);
      if(original.length>10*1024*1024)throw fail("The original source PDF exceeds the 10 MB limit.",413,"PAYMENT_SHEET_SOURCE_TOO_LARGE");
      let sourcePdf;
      try{sourcePdf=await PDFDocument.load(original,{updateMetadata:false});}catch{throw fail("The original source is not a valid PDF.",422,"PAYMENT_SHEET_SOURCE_INVALID");}
      const originalHash=await sha256Hex(original),sourcePages=sourcePdf.getPages(),pageCount=sourcePages.length;
      if(pageCount<1||pageCount>20)throw fail("Source PDF page count exceeds the 20-page preparation limit.",422,"PAYMENT_SHEET_SOURCE_PAGE_COUNT");
      if(!Array.isArray(preparedPages)||preparedPages.length!==config.signers.length*pageCount)throw fail("Every signer must supply one PNG image for every source page.",422,"PAYMENT_SHEET_SIGNER_PAGE_MISSING");
      const byPage=new Map();
      for(const item of preparedPages){
        const signerId=String(item?.signerId||""),pageNumber=Number(item?.pageNumber),key=signerId+":"+pageNumber;
        if(!signerId||!Number.isInteger(pageNumber)||pageNumber<1||pageNumber>pageCount||byPage.has(key))throw fail("Duplicate or invalid signer page identity.",422,"PAYMENT_SHEET_SIGNER_PAGE_DUPLICATE");
        const bytes=item?.bytes instanceof Uint8Array?item.bytes:new Uint8Array(item?.bytes||[]);
        if(!bytes.length||bytes.length>8*1024*1024)throw fail("Each signer PNG page must be no larger than 8 MB.",413,"PAYMENT_SHEET_PNG_TOO_LARGE");
        byPage.set(key,{signerId,pageNumber,bytes});
      }
      const expectedKeys=new Set(config.signers.flatMap(signer=>Array.from({length:pageCount},(_,index)=>String(signer.signerId)+":"+(index+1))));
      if(byPage.size!==expectedKeys.size||[...byPage.keys()].some(key=>!expectedKeys.has(key)))throw fail("Signer PNG page set does not exactly match the declared signers and source pages.",422,"PAYMENT_SHEET_SIGNER_PAGE_MISSING");
      let totalPixels=0;
      const validated=[];
      for(const signer of config.signers){
        const pngPages=[];
        const pageSizes=[];
        for(let pageNumber=1;pageNumber<=pageCount;pageNumber++){
          const supplied=byPage.get(String(signer.signerId)+":"+pageNumber),size=expectedPaymentPagePixels(sourcePages[pageNumber-1]);
          const allowedRegions=[...config.sharedRegions,signer.rowRegion,signer.signatureField];
          const checked=await decodeAndValidateMaskedPaymentPng(supplied.bytes,{expectedWidth:size.width,expectedHeight:size.height,pageNumber,allowedRegions});
          totalPixels+=checked.width*checked.height;
          if(totalPixels>12000000)throw fail("All signer PNG pages exceed the aggregate decoded-pixel limit.",413,"PAYMENT_SHEET_TOTAL_PIXELS_TOO_LARGE");
          pngPages.push({bytes:supplied.bytes});
          pageSizes.push(size);
          checked.rgba=null;
        }
        const copyBytes=await createPaymentPdfFromPngPages(pngPages,pageSizes);
        if(copyBytes.length>15*1024*1024)throw fail("Gateway-generated signer PDF exceeds the 15 MB limit.",413,"PAYMENT_SHEET_COPY_TOO_LARGE");
        await assertSanitizedRasterPaymentPdf(copyBytes);
        const copyHash=await sha256Hex(copyBytes);
        if(copyHash===originalHash)throw fail("Signer copy is identical to the original source.",422,"PAYMENT_SHEET_COPY_EQUALS_ORIGINAL");
        validated.push({signer,bytes:copyBytes,copyHash,pageCount});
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
          id,documentType:"PAYMENT_SHEET",...resolvePaymentSheetRecordProvenance({input,id,actualDataGateOpen:await actualDataGateOpen()}),confidentialityLevel:"L2",designatedFinanceOffice:String(clean(input.designatedFinanceOffice)||"Finance"),title:config.title,period:config.period,ownerCollectionEmail:config.ownerCollectionEmail,
          requesterUid:String(requester.uid),documentOwnerUid:String(input.documentOwnerUid),
          originalHash,originalStorageId,sharedRegions:config.sharedRegions,
          totalsRevealed:config.sharedRegions.some(region=>region.category==="totals"),signingMode:"PARALLEL",status:"PREPARED",
          termsVersion:null,termsAcceptedAt:null,termsAcceptedByUid:null,
          createdAt:now().toISOString(),
          signers:config.signers.map(signer=>({
            signerId:String(signer.signerId),signerName:String(signer.signerName||"").slice(0,120),
            email:String(signer.email).trim().toLowerCase(),uid:null,
            rowRegion:signer.rowRegion,signatureField:signer.signatureField,
            amount:signer.amount,currency:signer.currency,paymentMethod:signer.paymentMethod,particularsMode:signer.particularsMode,
            mobileNumberVerified:false,mobileVerifiedByUid:null,mobileVerifiedAt:null,particularsCiphertext:null,particularsVersion:0,
            status:"PENDING",invitationStatus:"NOT_SENT",confirmed:false,flagged:false,paidAt:null,paidByUid:null,paymentIdempotencyKey:null
          })),
          signerCopies,
          audit:[{event:"PAYMENT_SHEET_PREPARED_FROM_GATEWAY_VALIDATED_PNG",actorUid:String(requester.uid),at:now().toISOString(),originalHash,copyHashes:signerCopies.map(copy=>({signerId:copy.signerId,copyHash:copy.copyHash,pageCount:copy.pageCount}))}]
        };
        await meta.create("paymentSheets",id,record);
        return {id,status:"PREPARED",originalHash,signers:signerCopies.map(copy=>({signerId:copy.signerId,copyHash:copy.copyHash,pageCount:copy.pageCount}))};
      }catch(error){
        for(const storageId of stored)await storage.delete?.(storageId).catch?.(()=>{});
        throw error;
      }
    },
    async prepareFromRequesterPngArtifacts({input,sourceBytes,requester,preparedCopies,loadCopy}) {
      if(!requester?.uid||String(requester.uid)!==String(input?.requesterUid))throw fail("Requester identity mismatch.",403);
      if(String(input?.documentOwnerUid||"")!==String(requester.uid))throw fail("Only the authenticated document owner may prepare this payment sheet.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      const config=validatePreparedPaymentInput(input),original=new Uint8Array(sourceBytes||[]);
      if(!original.length)throw fail("The original source PDF is unavailable.",422,"PAYMENT_SHEET_SOURCE_INVALID");
      if(original.length>10*1024*1024)throw fail("The original source PDF exceeds the 10 MB limit.",413,"PAYMENT_SHEET_SOURCE_TOO_LARGE");
      let sourcePdf;
      try{sourcePdf=await PDFDocument.load(original,{updateMetadata:false});}catch{throw fail("The original source is not a valid PDF.",422,"PAYMENT_SHEET_SOURCE_INVALID");}
      const pageCount=sourcePdf.getPageCount();
      if(pageCount<1||pageCount>20)throw fail("Source PDF page count exceeds the 20-page preparation limit.",422,"PAYMENT_SHEET_SOURCE_PAGE_COUNT");
      if(!Array.isArray(preparedCopies)||preparedCopies.length!==config.signers.length||typeof loadCopy!=="function")throw fail("The isolated payment processor did not return one prepared PDF per signer.",503,"PAYMENT_SHEET_PROCESSOR_INVALID");
      const bySigner=new Map();
      for(const item of preparedCopies){
        const signerId=String(item?.signerId||"");
        if(!signerId||bySigner.has(signerId)||! /^[a-f0-9]{64}$/i.test(String(item?.copyHash||""))||Number(item?.pageCount)!==pageCount||!Number.isInteger(Number(item?.byteLength))||Number(item.byteLength)<1||Number(item.byteLength)>15*1024*1024||!Number.isInteger(Number(item?.chunkCount))||Number(item.chunkCount)<1)throw fail("The isolated payment processor returned invalid signer-copy metadata.",503,"PAYMENT_SHEET_PROCESSOR_INVALID");
        bySigner.set(signerId,item);
      }
      if(config.signers.some(signer=>!bySigner.has(String(signer.signerId))))throw fail("The isolated payment processor omitted a signer copy.",503,"PAYMENT_SHEET_PROCESSOR_INVALID");
      const originalHash=await sha256Hex(original),id="PAY-"+crypto.randomUUID(),stored=[];
      try{
        const originalStorageId=await privatePut("payment-sheets/"+id+"/requester-original.pdf",original);
        stored.push(originalStorageId);
        const signerCopies=[];
        for(const signer of config.signers){
          const artifact=bySigner.get(String(signer.signerId));
          const bytes=new Uint8Array(await loadCopy(String(signer.signerId),artifact));
          if(bytes.length!==Number(artifact.byteLength)||await sha256Hex(bytes)!==String(artifact.copyHash).toLowerCase()||String(artifact.copyHash).toLowerCase()===originalHash)throw fail("Gateway-generated signer PDF integrity verification failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
          let pdf;
          try{pdf=await PDFDocument.load(bytes,{updateMetadata:false});}catch{throw fail("Gateway-generated signer PDF is invalid.",422,"PAYMENT_SHEET_COPY_INVALID");}
          if(pdf.getPageCount()!==pageCount)throw fail("Gateway-generated signer PDF page count does not match the original.",422,"PAYMENT_SHEET_COPY_PAGE_COUNT");
          await assertSanitizedRasterPaymentPdf(bytes);
          const storageId=await privatePut("payment-sheets/"+id+"/signers/"+signer.signerId+"/masked.pdf",bytes);
          stored.push(storageId);
          signerCopies.push({signerId:String(signer.signerId),storageId,copyHash:String(artifact.copyHash).toLowerCase(),originalHash,pageCount});
        }
        const record={
          id,documentType:"PAYMENT_SHEET",...resolvePaymentSheetRecordProvenance({input,id,actualDataGateOpen:await actualDataGateOpen()}),confidentialityLevel:"L2",designatedFinanceOffice:String(clean(input.designatedFinanceOffice)||"Finance"),title:config.title,period:config.period,ownerCollectionEmail:config.ownerCollectionEmail,
          requesterUid:String(requester.uid),documentOwnerUid:String(input.documentOwnerUid),
          originalHash,originalStorageId,sharedRegions:config.sharedRegions,
          totalsRevealed:config.sharedRegions.some(region=>region.category==="totals"),signingMode:"PARALLEL",status:"PREPARED",
          termsVersion:null,termsAcceptedAt:null,termsAcceptedByUid:null,createdAt:now().toISOString(),
          signers:config.signers.map(signer=>({
            signerId:String(signer.signerId),signerName:String(signer.signerName||"").slice(0,120),
            email:String(signer.email).trim().toLowerCase(),uid:null,rowRegion:signer.rowRegion,signatureField:signer.signatureField,
            amount:signer.amount,currency:signer.currency,paymentMethod:signer.paymentMethod,particularsMode:signer.particularsMode,
            mobileNumberVerified:false,mobileVerifiedByUid:null,mobileVerifiedAt:null,particularsCiphertext:null,particularsVersion:0,
            status:"PENDING",invitationStatus:"NOT_SENT",confirmed:false,flagged:false,paidAt:null,paidByUid:null,paymentIdempotencyKey:null
          })),
          signerCopies,
          audit:[{event:"PAYMENT_SHEET_PREPARED_FROM_WORKERD_VALIDATED_PNG",actorUid:String(requester.uid),at:now().toISOString(),originalHash,copyHashes:signerCopies.map(copy=>({signerId:copy.signerId,copyHash:copy.copyHash,pageCount:copy.pageCount}))}]
        };
        await meta.create("paymentSheets",id,record);
        return {id,status:"PREPARED",originalHash,signers:signerCopies.map(copy=>({signerId:copy.signerId,copyHash:copy.copyHash,pageCount:copy.pageCount}))};
      }catch(error){
        for(const storageId of stored)await storage.delete?.(storageId).catch?.(()=>{});
        throw error;
      }
    },
    async getRequesterPreview({id,signerId,user}) {
      const record=await getRecord(id);
      if(String(user?.uid||"")!==String(record.requesterUid)||record.status!=="PREPARED")throw fail("Requester preview is restricted to the authenticated requester before invitation.",403,"PAYMENT_SHEET_PREVIEW_FORBIDDEN");
      const row=record.signers.find(item=>item.signerId===String(signerId));
      const asset=record.signerCopies.find(item=>item.signerId===String(signerId));
      if(!row||!asset||row.invitationStatus!=="NOT_SENT"||asset.originalHash!==record.originalHash)throw fail("Prepared signer preview is unavailable.",403,"PAYMENT_SHEET_PREVIEW_FORBIDDEN");
      const bytes=await privateGet(asset.storageId);
      if(await sha256Hex(bytes)!==asset.copyHash)throw fail("Prepared signer PDF integrity check failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
      return {bytes,hash:asset.copyHash,originalHash:asset.originalHash};
    },
    async getSignerCopy({id,signerId,user}) {
      const record=await getRecord(id);
      const row=record.signers.find(item=>item.signerId===String(signerId));
      if(!row||row.invitationStatus!=="SENT"||["SIGNED","PAID"].includes(String(row.status)))throw fail("This signer copy is not available to this account after signing.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      if(user?.emailVerified!==true||clean(user?.email).toLowerCase()!==String(row.email||"").toLowerCase())throw fail("This signer copy is not available to this account.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      if(row.uid&&String(row.uid)!==String(user?.uid||""))throw fail("This signer copy is not available to this account.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      if(!row.uid){row.uid=String(user.uid);record.audit.push({event:"PAYMENT_SHEET_SIGNER_IDENTITY_BOUND",actorUid:String(user.uid),signerId:row.signerId,at:now().toISOString()});await saveRecord(record);}
      const asset=record.signerCopies.find(item=>item.signerId===row.signerId);
      if(!asset||asset.originalHash!==record.originalHash)throw fail("Signer-copy source hash binding failed.",409,"PAYMENT_SHEET_HASH_BINDING_FAILED");
      const bytes=await privateGet(asset.storageId);
      if(await sha256Hex(bytes)!==asset.copyHash)throw fail("Signer-copy integrity check failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
      return {bytes,hash:asset.copyHash};
    },
    async saveParticulars({id,signerId,particulars,actor,sendSignerNotice,appUrl}) {
      const record=await getRecord(id),index=record.signers.findIndex(row=>row.signerId===String(signerId));
      if(index<0)throw fail("Signer row not found.",404);
      const row=record.signers[index],isSigner=String(actor?.uid||"")===String(row.uid||"");
      if(!isSigner)throw fail("Only the assigned signer may provide their receiving bank or mobile-money details.",403,"PAYMENT_PARTICULARS_SIGNER_ONLY");
      if(row.particularsMode!=="signer")throw fail("Signer-provided receiving details are required.",409,"PAYMENT_PARTICULARS_ENTRY_FORBIDDEN");
      if(!particulars||typeof particulars!=="object"||Array.isArray(particulars))throw fail("Payment particulars are required.");
      if(row.status==="PAID")throw fail("Paid payment particulars are locked; a paid row cannot be reopened.",409,"PAYMENT_PARTICULARS_LOCKED");
      const requestedPaymentMethod=clean(particulars.paymentMethod).toLowerCase();
      const paymentMethod=clean(row.paymentMethod||requestedPaymentMethod).toLowerCase();
      if(!METHODS.has(paymentMethod))throw fail("The requester has not selected a valid payment method for this payee.",422,"PAYMENT_SHEET_PAYMENT_METHOD_INVALID");
      if(row.paymentMethod&&requestedPaymentMethod&&requestedPaymentMethod!==paymentMethod)throw fail("The payment method is fixed by the requester and cannot be changed by the signer.",403,"PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
      const normalizedParticulars={...particulars,paymentMethod};
      if(paymentMethod==="mobile_money"&&(!clean(normalizedParticulars.provider)||!clean(normalizedParticulars.mobileNumber)||!clean(normalizedParticulars.registeredName)))throw fail("Mobile provider, mobile number and registered name are required.",422,"PAYMENT_PARTICULARS_INCOMPLETE");
      if(paymentMethod==="bank_account"&&(!clean(normalizedParticulars.bankName)||!clean(normalizedParticulars.accountName)||!clean(normalizedParticulars.accountNumber)))throw fail("Bank name, account name and account number are required.",422,"PAYMENT_PARTICULARS_INCOMPLETE");
      const existingParticulars=row.particularsCiphertext?await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}):null;
      const afterSignature=row.status==="SIGNED";
      const updated=updatePaymentParticulars({...row,particulars:existingParticulars},{particulars:normalizedParticulars,actorUid:actor.uid,now:now(),afterSignature});
      if(updated.particularsChanged===false)return {ok:true,status:row.status,particularsVersion:Number(row.particularsVersion||0),unchanged:true};
      const encrypted=await encryptPaymentParticulars(normalizedParticulars,{secret:secret(),envelopeId:id,signerId:row.signerId,version:updated.particularsVersion});
      const {particulars:discard,_transientParticulars,...safeRow}=updated;
      const next={...safeRow,paymentMethod,particularsCiphertext:encrypted};
      let reissueLink=null;
      if(afterSignature){
        next.signatureHistory=[...(row.signatureHistory||[]),{
          signedAt:row.signedAt||null,signedHash:row.signedHash||null,signatureHash:row.signatureHash||null,
          signedStorageId:row.signedStorageId||null,signatureStorageId:row.signatureStorageId||null,requesterPaymentDetailsStorageId:row.requesterPaymentDetailsStorageId||null,requesterPaymentDetailsHash:row.requesterPaymentDetailsHash||null,
          particularsVersion:Number(row.particularsVersion||0),supersededAt:now().toISOString()
        }].slice(-20);
        next.status="RESIGN_REQUIRED";next.confirmed=false;next.signedAt=null;next.signatureType=null;
        next.signatureHash=null;next.signedHash=null;next.signedStorageId=null;next.signatureStorageId=null;
        next.sessionTokenHash=null;next.sessionExpiresAt=null;next.emailLinkSessions=[];
        next.emailLinkSessionHash=null;next.emailLinkSessionStatus="revoked";next.emailLinkStatus="issued";
        const issued=await issueEmailSigningLink({envelopeId:id,signerId:row.signerId,email:row.email,now:now(),expiresAt:new Date(now().getTime()+7*24*60*60*1000).toISOString()});
        next.paymentInvitationExpiresAt=issued.record.expiresAt;
        const oldHash=String(row.tokenHash||"");
        next.emailLinkTokenHistory=[...(row.emailLinkTokenHistory||[]),...(oldHash?[{tokenHash:oldHash,status:"replaced",replacedAt:now().toISOString()}]:[])].slice(-20);
        next.tokenHash=issued.record.tokenHash;next.emailHash=issued.record.emailHash;next.invitationStatus="QUEUED";
        const base=String(appUrl||"").replace(/\/$/,"");
        if(/^https:\/\//i.test(base))reissueLink=base+"/?emailSignToken="+encodeURIComponent("irpa-payment-signer."+id+"."+row.signerId+"."+issued.token);
        record.status="IN_PROGRESS";
      }
      record.signers[index]=next;
      await appendAudit(record,{event:"PAYMENT_PARTICULARS_ENCRYPTED",actorUid:actor.uid,signerId:row.signerId,at:now().toISOString(),version:updated.particularsVersion,requiresResigning:afterSignature});
      await saveRecord(record);
      let notificationStatus="NOT_REQUIRED";
      if(afterSignature){
        try{
          if(!reissueLink||typeof sendSignerNotice!=="function")throw new Error("A secure signer re-invitation is unavailable.");
          const sent=await sendSignerNotice({email:row.email,link:reissueLink,kind:"signer"});
          if(sent?.accepted!==true)throw new Error("The re-signing invitation was not accepted by SMTP.");
          notificationStatus="SENT";record.signers[index].invitationStatus="SENT";
          await appendAudit(record,{event:"PAYMENT_RESIGN_INVITATION_SENT",actorUid:String(actor.uid),signerId:row.signerId,at:now().toISOString()});
        }catch(error){
          notificationStatus="FAILED";record.signers[index].invitationStatus="FAILED";
          await appendAudit(record,{event:"PAYMENT_RESIGN_INVITATION_FAILED",actorUid:String(actor.uid),signerId:row.signerId,at:now().toISOString(),code:String(error?.code||"MAIL_DELIVERY_FAILED")});
        }
        await saveRecord(record);
      }
      return {ok:true,status:record.signers[index].status,particularsVersion:updated.particularsVersion,requiresResigning:afterSignature,notificationStatus};
    },
    async verifyMobile({id,signerId,actor,numberMatched,registeredNameMatched}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==record.requesterUid)throw fail("Only the payer may verify mobile details.",403);
      const index=record.signers.findIndex(row=>row.signerId===String(signerId));
      if(index<0)throw fail("Signer row not found.",404);
      const existing=record.signers[index];
      if(!existing.particularsCiphertext)throw fail("Encrypted mobile particulars must be saved before verification.",409,"MOBILE_PARTICULARS_REQUIRED");
      const details=await decryptPaymentParticulars(existing.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:existing.signerId});
      if(!clean(details.mobileNumber)||!clean(details.registeredName))throw fail("A mobile number and registered name are required before verification.",409,"MOBILE_PARTICULARS_REQUIRED");
      const row=verifyMobileNumber(existing,{actorUid:actor.uid,numberMatched,registeredNameMatched,now:now()});
      record.signers[index]=row;
      record.audit.push({event:"MOBILE_NUMBER_MANUALLY_VERIFIED",actorUid:actor.uid,signerId:row.signerId,at:row.mobileVerifiedAt});
      await saveRecord(record);
      return {ok:true,mobileNumberVerified:true,mobileVerifiedByUid:row.mobileVerifiedByUid,mobileVerifiedAt:row.mobileVerifiedAt};
    },
    async getAudit({id,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid)&&String(actor?.uid||"")!==String(record.documentOwnerUid))throw fail("Only the document owner may read the payment-sheet audit trail.",403,"PAYMENT_SHEET_AUDIT_FORBIDDEN");
      await meta.create("paymentSheets_audit",crypto.randomUUID(),{paymentSheetId:record.id,...provenanceFields(record),event:"PAYMENT_SHEET_AUDIT_VIEWED",actorOffice:"Document Owner",actorUid:String(actor.uid),capacity:"DOCUMENT_OWNER",at:now().toISOString()});
      const events=await meta.list("paymentSheets_audit","paymentSheetId",id,200);
      return {ok:true,id,events:events.map(({id:_id,paymentSheetId,event,actorOffice,actorUid,capacity,at})=>({event,actorOffice,actorUid,capacity,at}))};
    },
    async markPaid({id,signerId,actor,idempotencyKey,financeAuthorized=false}) {
      const record=await getRecord(id);
      const actorUid=String(actor?.uid||"");
      const isRequester=actorUid===String(record.requesterUid||"");
      if(record.financeAttendantUid){
        const attendant=await currentFinanceAttendantForRecord(record);
        if(!isRequester&&actorUid!==attendant.uid)throw fail("Only the payer or the currently registered Finance attendant assigned to this sheet may mark payment.",403,"PAYMENT_MARK_PAID_FORBIDDEN");
      }else{
        const designatedFinance=typeof resolvePaymentFinanceAuthority==="function"&&await resolvePaymentFinanceAuthority(actor,record.designatedFinanceOffice)===true;
        if(!isRequester&&!designatedFinance)throw fail("Only the payer or the designated Finance office may mark payment.",403,"PAYMENT_MARK_PAID_FORBIDDEN");
      }
      const index=record.signers.findIndex(row=>row.signerId===String(signerId));
      if(index<0)throw fail("Signer row not found.",404);
      const existing=record.signers[index],key=clean(idempotencyKey);
      if(existing.authorisationStatus!=="AUTHORISED")throw fail("Only an AUTHORISED payment row can be marked paid.",409,"PAYMENT_SHEET_ROW_NOT_AUTHORISED");
      if(existing.status==="PAID"){
        if(key&&key===String(existing.paymentIdempotencyKey||""))return {ok:true,idempotent:true,status:"PAID",paidAt:existing.paidAt};
        throw fail("This signer payment has already been marked paid.",409,"PAYMENT_ALREADY_MARKED_PAID");
      }
      record.signers[index]=markPaymentRowPaid(existing,{actorUid:actor.uid,idempotencyKey:key,now:now()});
      record.signers[index].workflowStatus="PAID";
      record.status=record.signers.every(row=>row.status==="PAID")?"PAID":record.signers.every(row=>["SIGNED","PAID"].includes(row.status))?"SIGNED":"IN_PROGRESS";
      await appendAudit(record,{event:"PAYMENT_MARKED_PAID",actorUid:String(actor.uid),signerId:String(signerId),at:record.signers[index].paidAt,idempotencyKey:key});
      await saveRecord(record);
      return {ok:true,status:"PAID",paidAt:record.signers[index].paidAt};
    },
    async financePdf({id,actor}) {
      const record=await getRecord(id);
      if(record.financeAttendantUid){
        const attendant=await currentFinanceAttendantForRecord(record);
        if(String(actor?.uid||"")!==attendant.uid)throw fail("The Finance PDF is available only to the currently registered Finance attendant assigned to this sheet.",403,"PAYMENT_FINANCE_ACCESS_FORBIDDEN");
      }else{
        const financeAuthorized=typeof resolvePaymentFinanceAuthority==="function"&&await resolvePaymentFinanceAuthority(actor,record.designatedFinanceOffice)===true;
        if(financeAuthorized!==true)throw fail("Finance payment PDF access is restricted to the designated Finance office for this sheet.",403,"PAYMENT_FINANCE_ACCESS_FORBIDDEN");
      }
      const rows=[];
      for(const row of record.signers) {
        if(!["SIGNED","PAID"].includes(row.status)||row.authorisationStatus!=="AUTHORISED"||row.confirmed!==true||row.flagged===true||(row.paymentMethod==="mobile_money"&&row.mobileNumberVerified!==true))continue;
        const particulars=row.particularsCiphertext?await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}):{};
        rows.push({...row,particulars});
      }
      const bytes=await createFinancePaymentPdf({record,rows});
      await appendReadAudit(record,{event:"PAYMENT_FINANCE_PDF_READ",actorOffice:"Assigned Finance Attendant",actorUid:actor?.uid,capacity:"ASSIGNED_FINANCE_ATTENDANT"});
      return bytes;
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
