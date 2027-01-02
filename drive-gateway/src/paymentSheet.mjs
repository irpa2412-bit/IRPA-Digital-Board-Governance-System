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
const STRUCTURED_PAYMENT_SHEET_DECLARATION_VERSION="IRPA-PAYMENT-SHEET-DECLARATION-1.0";
const LEGACY_STRUCTURED_PAYMENT_SHEET_DECLARATION_VERSION="IRPA-PAYMENT-SHEET-CONFIDENTIALITY-1.0";
const STRUCTURED_PAYMENT_SHEET_PLACEMENT_VERSION=2;
// Version 2 applies to newly generated structured sheets; legacy signed rows keep their stored placement.
export function formatPaymentSheetSignedAtEAT(value){
 const timestamp=Date.parse(String(value||""));
 if(!Number.isFinite(timestamp))throw fail("A valid server signing timestamp is required.",422,"PAYMENT_SHEET_SIGNING_TIMESTAMP_INVALID");
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Dar_es_Salaam",day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}).formatToParts(new Date(timestamp)).map(part=>[part.type,part.value]));
 return parts.day+" "+parts.month+" "+parts.year+", "+parts.hour+":"+parts.minute+" EAT";
}
export function getStructuredPayeePlacement(rowIndex){
 const index=Number(rowIndex);
 if(!Number.isInteger(index)||index<0||index>9)throw fail("A structured payee row index is invalid.",422,"PAYMENT_SHEET_PLACEMENT_INVALID");
 const offset=index*5.8;
 return {
  nameField:{page:1,x:17.5,y:31+offset,width:20.5,height:4},
  signatureField:{page:1,x:39.5,y:29.6+offset,width:14.5,height:4},
  dateField:{page:1,x:59.1,y:31+offset,width:14.6,height:4}
 };
}
function drawPaymentSheetTextField(page,field,value,font,{maxFontSize=9,minFontSize=5}={}){
 if(!field||!String(value??"").trim())return;
 const crop=page.getCropBox(),x=Number(field.x)*crop.width/100+crop.x,y=crop.y+crop.height-(Number(field.y)+Number(field.height))*crop.height/100,w=Number(field.width)*crop.width/100,h=Number(field.height)*crop.height/100;
 if(![x,y,w,h].every(Number.isFinite)||w<=2||h<=0)throw fail("A payee text field has invalid placement geometry.",422,"PAYMENT_SHEET_TEXT_FIELD_INVALID");
 const text=String(value).slice(0,80),available=w-2;
 let size=Math.max(minFontSize,Math.min(maxFontSize,h*.72));
 const measured=font.widthOfTextAtSize(text,size);
 if(measured>available)size*=available/measured;
 if(size<minFontSize||font.widthOfTextAtSize(text,size)>available+.01)throw fail("The complete payee date or name cannot fit on one line in its assigned field.",422,"PAYMENT_SHEET_TEXT_FIELD_TOO_NARROW");
 page.drawText(text,{x:x+1,y:y+Math.max(1,(h-size)/2),size,font,maxWidth:available,color:rgb(0,0,0)});
}
const PAYMENT_SHEET_REQUESTER_CHECK_VERSION="IRPA-PAYMENT-SHEET-REQUESTER-CHECK-1.0";
const PAYMENT_SHEET_REQUESTER_CHECK_TEXT="I confirm that I have reviewed the returned signed Payment Sheet and checked the payee name, payment particulars, signature and date against the prepared pane before requesting authorisation.";
export const PAYMENT_SHEET_AUTHORISER_ROUTING_VERSION=2;
export function isLegacyPaymentSheetAuthoriserRoute(record){
 return Number(record?.authoriserRoutingVersion)!==PAYMENT_SHEET_AUTHORISER_ROUTING_VERSION;
}
export function paymentSheetAuthoriserSentRows(record){
 if(String(record?.authoriserLinkDeliveryStatus||"")!=="SENT")return [];
 const uid=String(record?.authoriserUid||"");
 const email=clean(record?.authoriserEmail).toLowerCase();
 if(!uid||!email)return [];
 const legacy=isLegacyPaymentSheetAuthoriserRoute(record);
 const legacyAuditSignerIds=new Set();
 if(legacy){
  for(const event of Array.isArray(record?.audit)?record.audit:[]){
   if(!["PAYMENT_SHEET_SENT_FOR_AUTHORIZATION","PAYMENT_SHEET_AUTHORISATION_EMAIL_RESENT"].includes(String(event?.event||"")))continue;
   if(String(event?.authoriserUid||"")!==uid||clean(event?.authoriserEmail).toLowerCase()!==email)continue;
   for(const signerId of Array.isArray(event?.signerIds)?event.signerIds:[])legacyAuditSignerIds.add(String(signerId));
  }
 }
 const submitted=new Set((Array.isArray(record?.authoriserSubmittedSignerIds)?record.authoriserSubmittedSignerIds:[]).map(String));
 return (Array.isArray(record?.signers)?record.signers:[]).filter(row=>{
  const signerId=String(row?.signerId||""),notice=row?.authoriserNotice||{};
  const noticeMatches=notice.status==="SENT"&&String(notice.authoriserUid||"")===uid&&clean(notice.authoriserEmail).toLowerCase()===email;
  const explicitlySubmitted=legacy?(noticeMatches||legacyAuditSignerIds.has(signerId)):(submitted.has(signerId)&&noticeMatches);
  return explicitlySubmitted&&["SIGNED","AUTHORISED","REJECTED","PAID"].includes(String(row?.status||""))&&row.confirmed===true&&row.flagged!==true;
 });
}
export const PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION="IRPA-PAYMENT-SHEET-AUTHORISER-ACCESS-1.0";
export const PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_TEXT="I confirm that I am entering the Payment Sheet authorisation category as the selected Executive Director or current ED delegate. I understand that the Gateway verifies my signed-in identity and current authority before opening this confidential document or accepting a decision.";
export function paymentSheetTemporaryAccessExpiry(){
  // Payment Sheet links and signed-document access have no calendar cutoff.
  // Authenticated requester UID and current authoriser authority checks remain mandatory.
  return null;}
const isStructuredPaymentSheet=record=>record?.documentType==="PAYMENT_SHEET"&&(
  record?.paymentSheetDeclaration?.accepted===true&&record?.paymentSheetDeclaration?.version===STRUCTURED_PAYMENT_SHEET_DECLARATION_VERSION||
  record?.confidentialityDeclaration?.accepted===true&&record?.confidentialityDeclaration?.version===LEGACY_STRUCTURED_PAYMENT_SHEET_DECLARATION_VERSION
);
function buildRequesterRegisterLink(appUrl,id){
  const base=String(appUrl||"").replace(/\/$/,"");
  return base+"/?portal=Signature%20Platform&paymentRequesterSheet="+encodeURIComponent(String(id||""));
}
const updateStructuredPaymentSheetStatus=record=>{
  if(!isStructuredPaymentSheet(record))return record?.status||"";
  const rows=Array.isArray(record.signers)?record.signers:[];
  if(!rows.length)return record.status||"PREPARED";
  const terminal=rows.every(row=>["AUTHORISED","REJECTED"].includes(String(row.status)));
  if(terminal){
    const authorised=rows.filter(row=>row.status==="AUTHORISED").length;
    record.status=authorised===rows.length?"AUTHORISED":authorised===0?"REJECTED":"PARTIALLY_AUTHORISED";
  }else if(rows.every(row=>["SIGNED","AUTHORISED","REJECTED"].includes(String(row.status)))){
    record.status="AWAITING_AUTHORISATION";
  }else if(rows.some(row=>["SIGNED","AUTHORISED","REJECTED"].includes(String(row.status)))){
    record.status="IN_PROGRESS";
  }else if(rows.every(row=>row.status==="SENT")){
    record.status="INVITATIONS_SENT";
  }else if(rows.some(row=>row.status==="SENT")){
    record.status="IN_PROGRESS";
  }
  return record.status;
};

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
    const page=pdf.addPage([595.28,841.89]),regular=await pdf.embedFont(StandardFonts.TimesRoman),bold=await pdf.embedFont(StandardFonts.TimesRomanBold);
    const ink=rgb(.12,.16,.19),muted=rgb(.35,.39,.42),rule=rgb(.68,.76,.71),green=rgb(.91,.95,.92),white=rgb(1,1,1);
    const left=42,right=553,width=right-left;let y=790;
    const wrap=(value,font,size,maxWidth)=>{
      const words=String(value??"—").split(/\s+/),lines=[];let current="";
      for(const word of words){const next=current?current+" "+word:word;if(current&&font.widthOfTextAtSize(next,size)>maxWidth){lines.push(current);current=word;}else current=next;}
      if(current)lines.push(current);return lines.length?lines:["—"];
    };
    const section=heading=>{
      page.drawRectangle({x:left,y:y-18,width,height:18,color:green,borderColor:rule,borderWidth:.5});
      page.drawText(String(heading).toUpperCase(),{x:left+7,y:y-12,size:8,font:bold,color:ink});y-=25;
    };
    const drawRow=(label,value,{strong=false}={})=>{
      const labelWidth=150,valueWidth=width-labelWidth-12,labels=wrap(label,bold,7.5,labelWidth-8),values=wrap(value,regular,8,valueWidth-8);
      const height=Math.max(21,Math.max(labels.length,values.length)*10+8);
      page.drawRectangle({x:left,y:y-height,width,height,color:white,borderColor:rule,borderWidth:.35});
      page.drawLine({start:{x:left+labelWidth,y},end:{x:left+labelWidth,y:y-height},color:rule,thickness:.35});
      labels.forEach((lineText,index)=>page.drawText(lineText,{x:left+5,y:y-12-index*10,size:7.5,font:bold,color:muted}));
      values.forEach((lineText,index)=>page.drawText(lineText,{x:left+labelWidth+6,y:y-12-index*10,size:8,font:strong?bold:regular,color:ink}));
      y-=height;
    };
    page.drawText("IMPROVEMENT OF RANGELAND IN PASTORAL AREAS (IRPA)",{x:left,y,size:10,font:bold,color:ink});
    page.drawText("Pastoral Prosperity",{x:left,y:y-15,size:8,font:regular,color:muted});
    page.drawText("PAYEE PAYMENT PARTICULARS",{x:left,y:y-42,size:16,font:bold,color:ink});
    page.drawLine({start:{x:left,y:y-50},end:{x:right,y:y-50},color:rule,thickness:1});y-=66;
    section("Document control");
    drawRow("Payment Sheet reference",record.reference||record.id,{strong:true});
    drawRow("Document title",record.title||"Payment Sheet");
    drawRow("Payment period",record.period||"—");
    drawRow("Prepared date",record.createdAt?new Date(record.createdAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam"}):"—");
    section("Payee and payment particulars");
    drawRow("Payee / beneficiary",row.signerName||"Registered payee");
    drawRow("Amount",String(row.amount)+" "+String(row.currency||record.currency||"TZS"),{strong:true});
    drawRow("Payment method",method==="bank_account"?"Bank transfer":"Mobile money");
    if(method==="bank_account"){
      drawRow("Bank",particulars.bankName);drawRow("Account name",particulars.accountName);drawRow("Account number",particulars.accountNumber);
      if(particulars.branch)drawRow("Branch",particulars.branch);
      if(particulars.swiftCode)drawRow("SWIFT / BIC",particulars.swiftCode);
    }else{
      drawRow("Mobile-money provider",particulars.provider);drawRow("Registered account name",particulars.registeredName);drawRow("Mobile number",particulars.mobileNumber);
      drawRow("Mobile verification","VERIFIED");
    }
    section("Signing and record integrity");
    drawRow("Signature status","SIGNED",{strong:true});
    drawRow("Prepared by","IRPA Payment Sheet Gateway");
    drawRow("Signed document SHA-256",row.signedHash||"Recorded in the payment-sheet audit");
    drawRow("Source document SHA-256",record.originalHash||"Recorded in the payment-sheet audit");
    drawRow("Document purpose","Supporting payment particulars; this document does not execute or confirm a payment.");
    page.drawLine({start:{x:left,y:43},end:{x:right,y:43},color:rule,thickness:.45});
    page.drawText("IRPA · PAYMENT SHEET · "+String(record.reference||record.id||"PENDING"),{x:left,y:30,size:6.5,font:regular,color:muted});
    stripPaymentPdfMetadata(pdf);
    return pdf.save({updateMetadata:false});
  })();
}

export function createFinancePaymentPdf({record,rows}) {
  const eligible=rows.filter(row=>row.status==="AUTHORISED"&&row.confirmed===true&&row.flagged!==true&&
    (row.paymentMethod!=="mobile_money"||row.mobileNumberVerified===true));
  return (async()=>{
    const pdf=stripPaymentPdfMetadata(await PDFDocument.create({updateMetadata:false}));
    const regular=await pdf.embedFont(StandardFonts.TimesRoman);
    const bold=await pdf.embedFont(StandardFonts.TimesRomanBold);
    const ink=rgb(.12,.16,.19),muted=rgb(.35,.39,.42),rule=rgb(.68,.76,.71),green=rgb(.91,.95,.92),white=rgb(1,1,1);
    const width=595.28,height=841.89,left=42,right=553,contentWidth=right-left,bottom=62;
    let page=null,y=0,pageNumber=0;
    const wrap=(value,font,size,maxWidth)=>{
      const words=String(value??"—").split(/\s+/),lines=[];let current="";
      for(const word of words){const next=current?current+" "+word:word;if(current&&font.widthOfTextAtSize(next,size)>maxWidth){lines.push(current);current=word;}else current=next;}
      if(current)lines.push(current);return lines.length?lines:["—"];
    };
    const newPage=()=>{
      page=pdf.addPage([width,height]);pageNumber++;y=790;
      page.drawText("IMPROVEMENT OF RANGELAND IN PASTORAL AREAS (IRPA)",{x:left,y,size:10,font:bold,color:ink});
      page.drawText("Pastoral Prosperity",{x:left,y:y-15,size:8,font:regular,color:muted});
      page.drawText("PAYMENT SHEET",{x:left,y:y-42,size:17,font:bold,color:ink});
      page.drawLine({start:{x:left,y:y-50},end:{x:right,y:y-50},color:rule,thickness:1});
      y-=66;
    };
    const ensure=needed=>{if(!page||y-needed<bottom)newPage();};
    const section=heading=>{
      ensure(32);y-=2;
      page.drawRectangle({x:left,y:y-18,width:contentWidth,height:18,color:green,borderColor:rule,borderWidth:.5});
      page.drawText(String(heading).toUpperCase(),{x:left+7,y:y-12,size:8,font:bold,color:ink});
      y-=24;
    };
    const row=(label,value,{strong=false}={})=>{
      const labelWidth=145,valueWidth=contentWidth-labelWidth-12;
      const labels=wrap(label,bold,7.5,labelWidth-8),values=wrap(value,regular,8,valueWidth-8);
      const lineCount=Math.max(labels.length,values.length),rowHeight=Math.max(20,lineCount*10+8);
      ensure(rowHeight);
      page.drawRectangle({x:left,y:y-rowHeight,width:contentWidth,height:rowHeight,color:white,borderColor:rule,borderWidth:.35});
      page.drawLine({start:{x:left+labelWidth,y},end:{x:left+labelWidth,y:y-rowHeight},color:rule,thickness:.35});
      labels.forEach((lineText,index)=>page.drawText(lineText,{x:left+5,y:y-12-index*10,size:7.5,font:bold,color:muted}));
      values.forEach((lineText,index)=>page.drawText(lineText,{x:left+labelWidth+6,y:y-12-index*10,size:8,font:strong?bold:regular,color:ink}));
      y-=rowHeight;
    };
    const table=(columns,items)=>{
      const drawLine=(values,header=false)=>{
        const wrapped=columns.map(column=>wrap(values[column.key]||"—",header?bold:regular,header?6.5:7,column.width-8));
        const rowHeight=Math.max(header?22:24,Math.max(...wrapped.map(lines=>lines.length))*9+8);
        ensure(rowHeight);
        let x=left;
        columns.forEach((column,index)=>{
          page.drawRectangle({x,y:y-rowHeight,width:column.width,height:rowHeight,color:header?green:white,borderColor:rule,borderWidth:.35});
          wrapped[index].forEach((lineText,lineIndex)=>page.drawText(lineText,{x:x+4,y:y-12-lineIndex*9,size:header?6.5:7,font:header?bold:regular,color:header?ink:muted}));
          x+=column.width;
        });
        y-=rowHeight;
      };
      drawLine(Object.fromEntries(columns.map(column=>[column.key,column.label])),true);
      items.forEach(item=>drawLine(item,false));
    };
    newPage();
    section("Document control");
    row("Document reference",record.reference||record.id,{strong:true});
    row("Document title",record.title||"Payment Sheet");
    row("Payment period",record.period||"—");
    row("Document status","AUTHORISED");
    row("Prepared date",record.createdAt?new Date(record.createdAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam"}):"—");
    row("Currency",record.currency||"TZS");
    row("Authorised payee rows",String(eligible.length));
    row("Finance destination office",record.designatedFinanceOffice||"Finance");
    row("Finance archive queue","AUTHORISED_PAYMENT_SHEETS");
    row("Finance handoff status","READY_FOR_PAYMENT",{strong:true});
    const authorisedTotal=eligible.reduce((sum,item)=>sum+(Number.isFinite(Number(item.amount))?Number(item.amount):0),0);
    row("Total authorised amount",authorisedTotal.toFixed(2)+" "+String(record.currency||"TZS"),{strong:true});
    section("Authorised payment particulars");
    const columns=[
      {key:"number",label:"S/N",width:27},
      {key:"payee",label:"Payee",width:112},
      {key:"daily",label:"Daily rate",width:68},
      {key:"days",label:"Days",width:36},
      {key:"amount",label:"Total",width:82},
      {key:"method",label:"Method",width:82},
      {key:"status",label:"Status",width:104}
    ];
    table(columns,eligible.map((row,index)=>({
      number:String(index+1),
      payee:String(row.signerName||"Registered payee"),
      daily:String(row.dailyAmount??"—")+" "+String(row.currency||record.currency||"TZS"),
      days:String(row.days??"—"),
      amount:String(row.amount??"—")+" "+String(row.currency||record.currency||"TZS"),
      method:row.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer",
      status:"AUTHORISED"
    })));
    for(let index=0;index<eligible.length;index++){
      const item=eligible[index],particulars=item.particulars||{};
      section("Payee "+(index+1)+" — receiving particulars");
      row("Payee / beneficiary",item.signerName||"Registered payee");
      row("Payment method",item.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer");
      row("Finance archive status",item.paymentArchive?.status||"ARCHIVED");
      row("Finance archive destination",item.paymentArchive?.destinationOffice||record.designatedFinanceOffice||"Finance");
      row("Finance archive queue",item.paymentArchive?.destinationQueue||"AUTHORISED_PAYMENT_SHEETS");
      row("Finance handoff status",item.paymentArchive?.handoffStatus||"READY_FOR_PAYMENT");
      row("Signed PDF SHA-256",item.signedHash||"Not recorded");
      row("Archived PDF SHA-256",item.paymentArchive?.hash||item.signedHash||"Not recorded");
      row("Archive routing date (EAT)",item.paymentArchive?.routedAt||item.paymentArchive?.archivedAt||"Timestamp recorded");
      if(item.paymentMethod==="bank_account"){
        row("Bank",particulars.bankName||"—");
        row("Account name",particulars.accountName||"—");
        row("Account number",particulars.accountNumber||"—");
        if(particulars.branch)row("Branch",particulars.branch);
        if(particulars.swiftCode)row("SWIFT / BIC",particulars.swiftCode);
      }else{
        row("Mobile-money provider",particulars.provider||"—");
        row("Registered account name",particulars.registeredName||"—");
        row("Mobile number",particulars.mobileNumber||"—");
        row("Mobile verification","VERIFIED");
      }
      const decision=item.authorisation||{};
      section("Row "+(index+1)+" — review and authorisation");
      row("Decision","AUTHORISED",{strong:true});
      row("Authorising UID",decision.authorisedByUid||decision.actorUid||item.authorisedByUid||"Recorded in audit trail");
      row("Decision date and time (EAT)",decision.decidedAt||decision.authorisedAt||item.authorisedAt||"Timestamp recorded");
      row("Decision note",decision.reason||decision.note||"No additional note recorded.");
    }
    section("Final release and record integrity");
    row("Release status","AUTHORISATION COMPLETE — supporting payment document only",{strong:true});
    row("Requester UID",record.requesterUid||"Recorded in document audit");
    row("Source document SHA-256",record.originalHash||"Not supplied");
    row("This document does not execute or confirm a payment.","");
    const pages=pdf.getPages();
    pages.forEach((target,index)=>{
      target.drawLine({start:{x:left,y:43},end:{x:right,y:43},color:rule,thickness:.45});
      target.drawText("IRPA · PAYMENT SHEET · "+String(record.reference||record.id||"PENDING"),{x:left,y:30,size:6.5,font:regular,color:muted});
      const label="Page "+(index+1)+" of "+pages.length,tw=regular.widthOfTextAtSize(label,6.5);
      target.drawText(label,{x:right-tw,y:30,size:6.5,font:regular,color:muted});
    });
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

export function createPaymentSheetService({meta,storage,env,renderMaskedPdf,notifyRequester,sendInvitation,audit,resolvePaymentFinanceAuthority,resolvePaymentFinanceAccount,resolveActualDataGate,now=()=>new Date()}={}) {
  if(!meta||!storage) throw new Error("Payment Sheet metadata and private storage adapters are required.");
  const secret=()=>env?.IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY||"";
  const actualDataGateOpen=async()=>typeof resolveActualDataGate==="function"&&await resolveActualDataGate()===true;
  const resolveFinanceAccess=async(actor,office)=>{
    if(typeof resolvePaymentFinanceAccount==="function"){
      const access=await resolvePaymentFinanceAccount(actor,office);
      return {authorized:access?.authorized===true,testAccount:access?.testAccount===true,testOwnerUid:String(access?.testOwnerUid||"")};
    }
    return {authorized:typeof resolvePaymentFinanceAuthority==="function"&&await resolvePaymentFinanceAuthority(actor,office)===true,testAccount:false,testOwnerUid:""};
  };
  const assertFinanceTestScope=(record,access)=>{
    if(access?.testAccount===true&&String(record?.dataMode||record?.recordOrigin||"").toUpperCase()!=="TRIAL")
      throw fail("A TEST Finance account may access only TRIAL Payment Sheets.",403,"PAYMENT_SHEET_TEST_ACCOUNT_ACTUAL_DATA_FORBIDDEN");
  };
  const getRecord=async id=>{const value=await meta.get("paymentSheets",id);if(!value)throw fail("Payment sheet not found.",404,"PAYMENT_SHEET_NOT_FOUND");return value;};
  const assertTemporaryAccess=()=>null;
  const saveRecord=async record=>{await meta.update("paymentSheets",record.id,record);return record;};
  const provenanceFields=record=>({recordOrigin:record.recordOrigin,environment:record.environment,trialData:record.trialData===true,fixture:record.fixture===true,fixtureRunId:record.fixtureRunId||null,...(isStructuredPaymentSheet(record)?{}:{confidentialityLevel:record.confidentialityLevel||"L2"})});
  const appendAudit=async(record,event)=>{record.audit.push(event);if(typeof audit?.write==="function")await audit.write(crypto.randomUUID(),{paymentSheetId:record.id,...provenanceFields(record),...event});};
  const appendReadAudit=async(record,{event,actorOffice,actorUid,capacity,...details})=>meta.create("paymentSheets_audit",crypto.randomUUID(),{paymentSheetId:record.id,...provenanceFields(record),event,actorOffice:String(actorOffice||"UNKNOWN_OFFICE"),actorUid:String(actorUid||""),capacity:String(capacity||"UNKNOWN_CAPACITY"),...details,at:now().toISOString()});
  const privatePut=async(path,bytes,contentType="application/pdf",classification=null)=>{
    if(typeof storage.put!=="function")throw fail("Private payment-sheet storage is unavailable.",503,"PAYMENT_SHEET_STORAGE_UNAVAILABLE");
    const result=await storage.put({path,bytes:new Uint8Array(bytes),contentType,metadata:{...(classification?{classification}:{}),noPublicAccess:true}});
    if(!result?.id)throw fail("Private payment-sheet storage did not return an object ID.",503,"PAYMENT_SHEET_STORAGE_UNAVAILABLE");
    return String(result.id);
  };
  const privateGet=async id=>{
    const bytes=await storage.get(String(id));
    if(!bytes)throw fail("Private payment-sheet asset is unavailable.",404,"PAYMENT_SHEET_ASSET_NOT_FOUND");
    return new Uint8Array(bytes);
  };
  const verifyFinanceArchive=async(record,row)=>{
    if(!isStructuredPaymentSheet(record)||row?.status!=="AUTHORISED"||row?.authorisation?.decision!=="AUTHORISED"||row?.confirmed!==true||row?.flagged===true)return {eligible:false,ready:false,modified:false};
    const requester=record.requesterIdentity,evidence=row.authorisation||{};
    if(!requester||String(requester.uid||"")!==String(record.requesterUid||"")||String(requester.signatureProfileUid||"")!==String(requester.uid||"")||!clean(requester.name)||!clean(requester.title)||!requester.signatureStorageId||!/^[a-f0-9]{64}$/i.test(String(requester.signatureHash||""))||!clean(evidence.authoriserName)||!clean(evidence.authoriserTitle)||String(evidence.signatureProfileUid||"")!==String(evidence.actorUid||"")||!evidence.authoriserSignatureStorageId||!/^[a-f0-9]{64}$/i.test(String(evidence.authoriserSignatureHash||"")))return {eligible:false,ready:false,modified:false};
    const validSignaturePng=async(storageId,hash)=>{
      try{
        const bytes=await privateGet(storageId),header=[137,80,78,71,13,10,26,10];
        return bytes instanceof Uint8Array&&bytes.length>=24&&header.every((value,index)=>bytes[index]===value)&&await sha256Hex(bytes)===String(hash).toLowerCase();
      }catch{return false;}
    };
    const [requesterSignatureValid,authoriserSignatureValid]=await Promise.all([
      validSignaturePng(requester.signatureStorageId,requester.signatureHash),
      validSignaturePng(evidence.authoriserSignatureStorageId,evidence.authoriserSignatureHash)
    ]);
    if(!requesterSignatureValid||!authoriserSignatureValid)return {eligible:false,ready:false,modified:false};
    const office=clean(record.designatedFinanceOffice);
    if(!office)throw fail("The authorised Payment Sheet has no registered Finance destination.",409,"PAYMENT_FINANCE_DESTINATION_MISSING");
    const archive=row.paymentArchive||{};
    if(archive.status!=="ARCHIVED"||!archive.storageId||!row.signedStorageId)throw fail("The authorised payee row has no preserved Gateway archive copy.",409,"PAYMENT_FINANCE_ARCHIVE_MISSING");
    const signedHash=String(row.signedHash||"").toLowerCase();
    if(!HEX.test(signedHash)||String(archive.hash||"").toLowerCase()!==signedHash)throw fail("The Finance archive hash does not match the signed payee record.",409,"PAYMENT_FINANCE_ARCHIVE_HASH_MISMATCH");
    const [signedBytes,archiveBytes]=await Promise.all([privateGet(row.signedStorageId),privateGet(archive.storageId)]);
    const isPdf=bytes=>bytes.length>=5&&String.fromCharCode(...bytes.subarray(0,5))==="%PDF-";
    if(!isPdf(signedBytes)||!isPdf(archiveBytes)||await sha256Hex(signedBytes)!==signedHash||await sha256Hex(archiveBytes)!==signedHash)throw fail("The signed document or Finance archive copy failed Gateway SHA-256 verification.",409,"PAYMENT_FINANCE_ARCHIVE_INTEGRITY_FAILED");
    const handoffStatus=row.paymentMethod==="mobile_money"&&row.mobileNumberVerified!==true?"AWAITING_MOBILE_VERIFICATION":"READY_FOR_PAYMENT";
    const queue="AUTHORISED_PAYMENT_SHEETS";
    const routedAt=String(archive.routedAt||archive.archivedAt||now().toISOString());
    const modified=archive.destinationOffice!==office||archive.destinationQueue!==queue||archive.handoffStatus!==handoffStatus||String(archive.sourceHash||"").toLowerCase()!==signedHash||!archive.routedAt;
    if(modified){
      row.paymentArchive={...archive,destinationOffice:office,destinationQueue:queue,handoffStatus,sourceHash:signedHash,hash:signedHash,routedAt,...(handoffStatus==="READY_FOR_PAYMENT"?{readyAt:archive.readyAt||routedAt}:{})};
      await appendAudit(record,{event:"PAYMENT_SHEET_FINANCE_ARCHIVE_ROUTED",actorUid:"GATEWAY_SYSTEM",actorIdentityType:"GATEWAY_SYSTEM",authorisationActorUid:String(row.authorisation.actorUid||row.authorisedByUid||""),signerId:String(row.signerId),at:routedAt,destinationOffice:office,destinationQueue:queue,handoffStatus,signedHash,archiveHash:signedHash});
    }
    return {eligible:true,ready:handoffStatus==="READY_FOR_PAYMENT",handoffStatus,modified};
  };
  const verifyFinanceIdentityReferences=async record=>{
    const requester=record?.requesterIdentity;
    if(!requester||!clean(requester.uid)||String(requester.uid)!==String(record.requesterUid||"")||String(requester.signatureProfileUid||"")!==String(requester.uid||"")||!clean(requester.name)||!clean(requester.title)||!clean(requester.email)||!["employees","members"].includes(String(requester.sourceCollection||""))||String(requester.signatureType||"")!=="SAVED_PROFILE"||!requester.signatureStorageId||!/^[a-f0-9]{64}$/i.test(String(requester.signatureHash||"")))return {complete:false,reason:"REQUESTER_IDENTITY_REFERENCE_MISSING"};
    const validSignaturePng=async(storageId,hash)=>{
      try{
        const bytes=await privateGet(storageId),header=[137,80,78,71,13,10,26,10];
        return bytes instanceof Uint8Array&&bytes.length>=24&&header.every((value,index)=>bytes[index]===value)&&await sha256Hex(bytes)===String(hash).toLowerCase();
      }catch{return false;}
    };
    if(!await validSignaturePng(requester.signatureStorageId,requester.signatureHash))return {complete:false,reason:"REQUESTER_SIGNATURE_REFERENCE_INVALID"};
    const decisions=(record.signers||[]).filter(row=>["AUTHORISED","REJECTED"].includes(String(row?.authorisation?.decision||"")));
    for(const row of decisions){
      const evidence=row.authorisation;
      if((String(evidence.decision)!==String(row.status)&&row.status!=="PAID")||!clean(evidence.actorUid)||!clean(evidence.authoriserName)||!clean(evidence.authoriserTitle)||String(evidence.signatureProfileUid||"")!==String(evidence.actorUid)||String(evidence.authoriserSignatureType||"")!=="SAVED_PROFILE"||!evidence.authoriserSignatureStorageId||!/^[a-f0-9]{64}$/i.test(String(evidence.authoriserSignatureHash||"")))return {complete:false,reason:"AUTHORISER_IDENTITY_REFERENCE_MISSING"};
      if(!await validSignaturePng(evidence.authoriserSignatureStorageId,evidence.authoriserSignatureHash))return {complete:false,reason:"AUTHORISER_SIGNATURE_REFERENCE_INVALID"};
    }
    return {complete:true,reason:null};
  };
  const appendPaymentIdentityReferencePages=async(pdf,record,{authority=null,includePendingAuthoriser=false}={})=>{
    const regular=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
    const ink=rgb(.12,.16,.19),muted=rgb(.35,.39,.42),rule=rgb(.68,.76,.71);
    const safe=value=>String(value??"—").replace(/[^ -~]/g,"?").slice(0,140);
    const drawBox=(page,x,y,width,height,label)=>{
      page.drawRectangle({x,y,width,height,borderColor:rule,borderWidth:.8});
      page.drawText(label,{x:x+8,y:y+height-13,size:7,font:bold,color:muted});
    };
    const loadSignature=async(storageId,hash,errorCode)=>{
      if(!storageId||!/^[a-f0-9]{64}$/i.test(String(hash||"")))throw fail("A requester or authoriser signature reference is missing its verified storage ID or SHA-256 hash.",409,errorCode);
      const bytes=await privateGet(storageId);
      const pngHeader=[137,80,78,71,13,10,26,10];
      if(!(bytes instanceof Uint8Array)||bytes.length<24||pngHeader.some((value,index)=>bytes[index]!==value)||await sha256Hex(bytes)!==String(hash).toLowerCase())throw fail("A stored requester or authoriser signature failed PNG/SHA-256 verification.",409,errorCode);
      try{return await pdf.embedPng(bytes);}catch{throw fail("A stored requester or authoriser signature is not a readable PNG.",409,errorCode);}
    };
    const drawIdentityPageHeader=(page,title,subtitle)=>{
      page.drawText("IMPROVEMENT OF RANGELAND IN PASTORAL AREAS (IRPA)",{x:42,y:756,size:9,font:bold,color:ink});
      page.drawText(title,{x:42,y:724,size:15,font:bold,color:ink});
      page.drawText(subtitle,{x:42,y:704,size:8,font:regular,color:muted});
      page.drawLine({start:{x:42,y:690},end:{x:570,y:690},color:rule,thickness:.8});
    };
    const requester=record.requesterIdentity;
    if(!requester||String(requester.uid||"")!==String(record.requesterUid||"")||String(requester.signatureProfileUid||"")!==String(requester.uid||"")||!clean(requester.name)||!clean(requester.title)||!requester.signatureStorageId)throw fail("The Payment Sheet requester identity reference is incomplete; requester name, official title and UID-matched saved signature are required.",409,"PAYMENT_SHEET_REQUESTER_IDENTITY_UNAVAILABLE");
    const requesterImage=await loadSignature(requester.signatureStorageId,requester.signatureHash,"PAYMENT_SHEET_REQUESTER_SIGNATURE_INTEGRITY_FAILED");
    {
      const page=pdf.addPage([612,792]);
      drawIdentityPageHeader(page,"REQUESTER IDENTITY & SIGNATURE REFERENCE","Register-derived identity and active Signature Profile specimen recorded when this Payment Sheet was created.");
      page.drawText("Payment Sheet reference: "+safe(record.reference||record.id),{x:48,y:660,size:9,font:bold,color:ink});
      page.drawText("Title: "+safe(record.title),{x:48,y:640,size:9,font:regular,color:ink});
      page.drawText("Period: "+safe(record.period),{x:48,y:622,size:9,font:regular,color:ink});
      page.drawText("REQUESTER / DOCUMENT OWNER",{x:48,y:574,size:9,font:bold,color:ink});
      page.drawText("Name: "+safe(requester.name),{x:48,y:550,size:10,font:bold,color:ink});
      page.drawText("Official title: "+safe(requester.title),{x:48,y:530,size:9,font:regular,color:ink});
      page.drawText("Email: "+safe(requester.email),{x:48,y:510,size:8,font:regular,color:muted});
      page.drawText("Firebase UID: "+safe(requester.uid),{x:48,y:492,size:8,font:regular,color:muted});
      page.drawText("Register source: "+safe(requester.sourceCollection),{x:48,y:474,size:8,font:regular,color:muted});
      drawBox(page,48,306,235,132,"REQUESTER SIGNATURE");
      const iw=requesterImage.width,ih=requesterImage.height,scale=Math.min(210/iw,76/ih);
      page.drawImage(requesterImage,{x:60+(210-iw*scale)/2,y:324+(76-ih*scale)/2,width:iw*scale,height:ih*scale});
      page.drawText("Signature Profile UID: "+safe(requester.signatureProfileUid),{x:48,y:286,size:7,font:regular,color:muted});
      page.drawText("Signature SHA-256: "+String(requester.signatureHash||"").slice(0,64),{x:48,y:270,size:6,font:regular,color:muted});
      page.drawText("Recorded: "+safe(requester.recordedAt),{x:48,y:252,size:7,font:regular,color:muted});
      page.drawText("This reference records the requester and document owner; it does not execute a payment.",{x:48,y:72,size:8,font:regular,color:muted});
    }
    const decisions=(record.signers||[]).filter(row=>row.authorisation&&["AUTHORISED","REJECTED"].includes(String(row.authorisation.decision||row.status)));
    for(const row of decisions){
      const evidence=row.authorisation||{},authoriserImage=await loadSignature(evidence.authoriserSignatureStorageId,evidence.authoriserSignatureHash,"PAYMENT_SHEET_AUTHORISER_SIGNATURE_INTEGRITY_FAILED");
      let page=pdf.addPage([612,792]);
      drawIdentityPageHeader(page,"AUTHORISER DECISION & SIGNATURE REFERENCE","Decision evidence for one signed payee row; appended after the original signed payee documents.");
      page.drawText("Payment Sheet reference: "+safe(record.reference||record.id),{x:48,y:660,size:9,font:bold,color:ink});
      page.drawText("Payee: "+safe(row.signerName||row.email),{x:48,y:638,size:9,font:bold,color:ink});
      page.drawText("Decision: "+safe(evidence.decision||row.status),{x:48,y:614,size:10,font:bold,color:ink});
      page.drawText("Decision date: "+safe(evidence.decidedAt),{x:48,y:594,size:8,font:regular,color:muted});
      page.drawText("Authoriser name: "+safe(evidence.authoriserName),{x:48,y:556,size:10,font:bold,color:ink});
      page.drawText("Official title: "+safe(evidence.authoriserTitle),{x:48,y:536,size:9,font:regular,color:ink});
      page.drawText("Capacity: "+safe(evidence.capacity)+" · Authority: "+safe(evidence.authorityRole),{x:48,y:516,size:8,font:regular,color:muted});
      page.drawText("Authoriser Firebase UID: "+safe(evidence.actorUid),{x:48,y:498,size:7,font:regular,color:muted});
      page.drawText("ED Firebase UID: "+safe(evidence.edUid)+" · Delegation: "+safe(evidence.delegationId||"ED office-holder"),{x:48,y:482,size:7,font:regular,color:muted});
      drawBox(page,48,330,235,132,"AUTHORISER SIGNATURE");
      const iw=authoriserImage.width,ih=authoriserImage.height,scale=Math.min(210/iw,76/ih);
      page.drawImage(authoriserImage,{x:60+(210-iw*scale)/2,y:348+(76-ih*scale)/2,width:iw*scale,height:ih*scale});
      page.drawText("Signature Profile UID: "+safe(evidence.signatureProfileUid),{x:48,y:310,size:7,font:regular,color:muted});
      page.drawText("Signature SHA-256: "+String(evidence.authoriserSignatureHash||"").slice(0,64),{x:48,y:294,size:6,font:regular,color:muted});
      page.drawText("Authorisation comment:",{x:48,y:272,size:8,font:bold,color:ink});
      const comment=String(evidence.reason||"No additional comment recorded.");
      const wrappedLines=[];
      for(const paragraph of comment.split("\n")){
        const words=paragraph.trim().split(" ").filter(Boolean);
        if(!words.length){wrappedLines.push("");continue;}
        let current="";
        for(const rawWord of words){
          let word=rawWord;
          while(word.length>100){
            if(current){wrappedLines.push(current);current="";}
            wrappedLines.push(word.slice(0,100));word=word.slice(100);
          }
          if(current&&current.length+1+word.length>100){wrappedLines.push(current);current=word;}
          else current=current?current+" "+word:word;
        }
        if(current)wrappedLines.push(current);
      }
      let cy=254;
      for(const part of wrappedLines){
        if(cy<112){
          page=pdf.addPage([612,792]);
          drawIdentityPageHeader(page,"AUTHORISER COMMENT — CONTINUED","Continuation of the complete authoriser comment; part of the same signed decision reference.");
          page.drawText("Payment Sheet reference: "+safe(record.reference||record.id),{x:48,y:660,size:9,font:bold,color:ink});
          page.drawText("Payee: "+safe(row.signerName||row.email),{x:48,y:642,size:9,font:bold,color:ink});
          cy=614;
        }
        page.drawText(safe(part),{x:48,y:cy,size:8,font:regular,color:ink,maxWidth:510});cy-=14;
      }
      page.drawText("This signed decision is payment authorisation evidence. It is not proof that a bank transfer or cash payment was executed.",{x:48,y:72,size:7,font:regular,color:muted,maxWidth:510});
    }
    if(includePendingAuthoriser&&(record.signers||[]).some(row=>row.status==="SIGNED"&&!row.authorisation)){
      const name=clean(authority?.displayName),title=clean(authority?.appointmentTitle||authority?.authorityRole);
      if(!name||!title)throw fail("The current authoriser's verified register name and official title are required for the signature placement preview.",409,"PAYMENT_SHEET_AUTHORISER_IDENTITY_UNAVAILABLE");
      const page=pdf.addPage([612,792]);
      drawIdentityPageHeader(page,"AUTHORISER SIGNATURE PLACEMENT PREVIEW","Preview only — no authorisation decision has been recorded on this page.");
      page.drawText("Payment Sheet reference: "+safe(record.reference||record.id),{x:48,y:660,size:9,font:bold,color:ink});
      page.drawText("Authoriser name: "+safe(name),{x:48,y:620,size:10,font:bold,color:ink});
      page.drawText("Official title: "+safe(title),{x:48,y:600,size:9,font:regular,color:ink});
      page.drawText("Decision and comment will be recorded against the selected payee row.",{x:48,y:572,size:8,font:regular,color:muted});
      drawBox(page,48,360,235,132,"SIGNATURE PLACEMENT — APPENDED REFERENCE PAGE");
      page.drawText("Your confirmed Signature Profile specimen will appear in this box when the decision is submitted.",{x:60,y:334,size:8,font:regular,color:muted,maxWidth:460});
      page.drawText("PREVIEW ONLY · NOT YET AUTHORISED",{x:48,y:72,size:8,font:bold,color:muted});
    }
  };
  const buildCompiledSheet=async(record,{baseStorageId=record.originalStorageId,signerIds=null}={})=>{
    const original=await privateGet(baseStorageId);
    const pdf=await PDFDocument.load(original,{updateMetadata:false});
    const selected=signerIds?new Set(signerIds.map(String)):null;
    const textFont=await pdf.embedFont(StandardFonts.Helvetica);
    const drawLegacyFieldText=(field,value)=>{if(!field||!String(value||"").trim())return;const target=pdf.getPages()[Number(field.page||1)-1];if(!target)throw fail("A signer name or date field references a missing source page.",422,"PAYMENT_SHEET_TEXT_FIELD_INVALID");const box=target.getCropBox(),x=Number(field.x)*box.width/100+box.x,y=box.y+box.height-(Number(field.y)+Number(field.height))*box.height/100,w=Number(field.width)*box.width/100,h=Number(field.height)*box.height/100,size=Math.max(6,Math.min(9,h*.72));target.drawText(String(value).slice(0,80),{x,y:y+Math.max(1,(h-size)/2),size,font:textFont,maxWidth:w,color:rgb(0,0,0)});};
    for(const [rowIndex,row] of (record.signers||[]).entries()){
      const eligible=isStructuredPaymentSheet(record)?row.status==="AUTHORISED":["SIGNED","PAID"].includes(String(row.status));
      if(!eligible||!row.signatureStorageId||(selected&&!selected.has(String(row.signerId))))continue;
      const payloadBytes=await privateGet(row.signatureStorageId);
      let payload;
      try{payload=JSON.parse(new TextDecoder().decode(payloadBytes));}catch{throw fail("A stored signer signature could not be read for requester compilation.",409,"PAYMENT_COMPILED_SIGNATURE_INVALID");}
      const placementVersion=isStructuredPaymentSheet(record)&&Number(row.signaturePlacementVersion||0)>=STRUCTURED_PAYMENT_SHEET_PLACEMENT_VERSION?STRUCTURED_PAYMENT_SHEET_PLACEMENT_VERSION:1,placement=placementVersion===STRUCTURED_PAYMENT_SHEET_PLACEMENT_VERSION?getStructuredPayeePlacement(rowIndex):row,field=placement.signatureField||row.signatureField||{},page=pdf.getPages()[Number(field.page||1)-1];
      if(!page)throw fail("A signer signature field references a missing source page.",422,"PAYMENT_SHEET_SIGNATURE_FIELD_INVALID");
      const crop=page.getCropBox(),x=Number(field.x)*crop.width/100+crop.x,y=crop.y+crop.height-(Number(field.y)+Number(field.height))*crop.height/100,w=Number(field.width)*crop.width/100,h=Number(field.height)*crop.height/100;
      if(payload.type==="drawn"&&String(payload.value||"").startsWith("data:image/png;base64,")){
        const raw=payload.value.slice("data:image/png;base64,".length),imageBytes=Uint8Array.from(atob(raw),character=>character.charCodeAt(0)),image=await pdf.embedPng(imageBytes),scale=Math.min(w/image.width,h/image.height),width=image.width*scale,height=image.height*scale;
        page.drawImage(image,{x:x+(w-width)/2,y:y+(h-height)/2,width,height});
      }else if(payload.type==="typed"&&String(payload.value||"").trim()){
        const font=await pdf.embedFont(StandardFonts.HelveticaOblique);
        if(placementVersion===STRUCTURED_PAYMENT_SHEET_PLACEMENT_VERSION)drawPaymentSheetTextField(page,field,payload.value,font,{maxFontSize:18,minFontSize:5});
        else{const size=Math.max(7,Math.min(18,h*0.6));page.drawText(String(payload.value).slice(0,120),{x,y:y+Math.max(1,(h-size)/2),size,font,maxWidth:w,color:rgb(0,0,0)});}
      }else throw fail("A stored signer signature has an unsupported format.",409,"PAYMENT_COMPILED_SIGNATURE_INVALID");
      if(placementVersion===STRUCTURED_PAYMENT_SHEET_PLACEMENT_VERSION){drawPaymentSheetTextField(page,placement.nameField||row.nameField,payload.signerName,textFont);drawPaymentSheetTextField(page,placement.dateField||row.dateField,payload.signedDate,textFont);}
      else{drawLegacyFieldText(row.nameField,payload.signerName);drawLegacyFieldText(row.dateField,payload.signedDate);}
    }
    if(isStructuredPaymentSheet(record))await appendPaymentIdentityReferencePages(pdf,record);
    const bytes=new Uint8Array(await pdf.save({useObjectStreams:false,updateMetadata:false}));
    const hash=await sha256Hex(bytes),storageId=await privatePut("payment-sheets/"+record.id+"/requester-compiled.pdf",bytes,"application/pdf",isStructuredPaymentSheet(record)?null:undefined);
    return {storageId,hash};
  };
  const clearAuthoriserAssignment=async(record,{reasonCode="PAYMENT_SHEET_ED_DELEGATION_REQUIRED",actorUid="",at=now().toISOString()}={})=>{
    const previousUid=String(record.authoriserUid||""),previousEmail=clean(record.authoriserEmail).toLowerCase();
    record.authoriserUid=null;record.authoriserEmail="";record.authoriserStatus="NOT_FOUND";
    record.authoriserAuthorityRole=null;record.authoriserEdUid=null;record.authoriserDelegationId=null;
    record.authoriserAccessDeclaration=null;record.authoriserSubmittedSignerIds=[];record.authoriserResolutionReasonCode=String(reasonCode);
    record.authoriserLinkDeliveryStatus="NOT_ASSIGNED";
    record.authoriserTokenHash=null;record.authoriserTokenStatus="revoked";record.authoriserTokenExpiresAt=null;
    record.authoriserSessionTokenHash=null;record.authoriserSessionStatus="revoked";record.authoriserSessionExpiresAt=null;
    await appendAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_AUTHORITY_NO_LONGER_CURRENT",actorUid:String(actorUid||""),at,previousAuthoriserUid:previousUid||null,previousAuthoriserEmail:previousEmail||null,reasonCode:String(reasonCode)});
  };
  const ownerSessionValid=async(record,token,user)=>{
    const value=String(token||"");
    return Boolean(record.ownerCollectionLinkStatus==="SENT"&&user?.emailVerified===true&&clean(user?.email).toLowerCase()===String(record.ownerCollectionEmail||"").toLowerCase()&&value&&await sha256Hex(value)===String(record.ownerCollectionSessionHash||"")&&String(record.ownerCollectionSessionUid||"")===String(user?.uid||"")&&Date.parse(String(record.ownerCollectionSessionExpiresAt||""))>now().getTime());
  };
  const assertCurrentAuthoriser=(record,actor,authority)=>{
     const uid=String(actor?.uid||""),capacity=String(authority?.capacity||"").toUpperCase(),edUid=String(authority?.edUid||""),employeeRegisterUid=String(authority?.employeeRegisterUid||""),delegationId=String(authority?.delegationId||"");
     if(!uid||String(authority?.uid||"")!==uid||!edUid)throw fail("The signed-in UID must resolve to a current Executive Director or ED delegation authority.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
     if(record?.documentType!=="PAYMENT_SHEET"||record.authoriserStatus!=="ASSIGNED"||String(record.authoriserUid||"")!==uid||clean(record.authoriserEmail).toLowerCase()!==clean(actor?.email).toLowerCase())throw fail("This Payment Sheet is not assigned to the signed-in account.",403,"PAYMENT_SHEET_NOMINATED_AUTHORISER_MISMATCH");
     if(uid===String(record.requesterUid||"")||uid===String(record.documentOwnerUid||""))throw fail("The requester/document owner cannot authorise their own Payment Sheet.",403,"PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");
     if(record.authoriserLinkDeliveryStatus!=="SENT"||!paymentSheetAuthoriserSentRows(record).length)throw fail("This Payment Sheet has not been explicitly sent to the selected authoriser.",403,"PAYMENT_SHEET_AUTHORISER_NOT_SENT");
     if(capacity==="OFFICE_HOLDER"&&(employeeRegisterUid?employeeRegisterUid!==edUid:edUid!==uid))throw fail("The Executive Director office-holder Employee Register appointment does not match the resolved authority record.",403,"PAYMENT_SHEET_ED_IDENTITY_MISMATCH");
     if(capacity==="DELEGATE"&&(!delegationId||(employeeRegisterUid?employeeRegisterUid===edUid:edUid===uid)))throw fail("A current ED delegation record is required for an alternate authoriser.",403,"PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
     if(!["OFFICE_HOLDER","DELEGATE"].includes(capacity))throw fail("The resolved authority record has no valid office-holder or delegation capacity.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
       if(capacity==="OFFICE_HOLDER"&&String(authority?.authorityRole||"")!=="Executive Director")throw fail("The office-holder authority role is not the Executive Director.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
       if(capacity==="DELEGATE"&&String(authority?.authorityRole||"")!=="ED Delegate")throw fail("The delegated authority role is not an active ED delegate.",403,"PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
     if(authority?.testAccount===true&&String(record?.dataMode||record?.recordOrigin||"").toUpperCase()!=="TRIAL")throw fail("A TEST authoriser account may decide only TRIAL Payment Sheets.",403,"PAYMENT_SHEET_TEST_ACCOUNT_ACTUAL_DATA_FORBIDDEN");
     return uid;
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
       const authoriserLink=base+"/?emailSignToken="+encodeURIComponent("irpa-payment-authoriser."+id);
       if(record.authoriserStatus==="ASSIGNED"&&record.authoriserUid){
         record.authoriserTokenHash=null;record.authoriserTokenStatus="not_issued";record.authoriserTokenExpiresAt=null;
         record.authoriserSessionTokenHash=null;record.authoriserSessionStatus="revoked";record.authoriserSessionExpiresAt=null;
         if(record.authoriserLinkDeliveryStatus!=="SENT")record.authoriserLinkDeliveryStatus="NOT_SENT";
       }else{
         record.authoriserLinkDeliveryStatus="NOT_ASSIGNED";
         record.authoriserTokenHash=null;record.authoriserTokenStatus="not_issued";
       }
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
        const issued=await issueEmailSigningLink({envelopeId:id,signerId:row.signerId,email:row.email,now:now(),secret:tokenSecret});
        delete row.paymentInvitationExpiresAt;
        row.emailLinkTokenHistory=[...(row.emailLinkTokenHistory||[]),...(previousTokenHash?[{tokenHash:previousTokenHash,status:"replaced",replacedAt:now().toISOString()}]:[])].slice(-20);
        row.tokenHash=issued.record.tokenHash;row.emailHash=issued.record.emailHash;row.emailLinkStatus="issued";
        row.emailLinkSessions=[];
        const token=id+"."+row.signerId+"."+issued.token;
        const link=base+"/?emailSignToken="+encodeURIComponent("irpa-payment-signer."+token);
        let delivery;
        try{
          const sent=await sendLink({email:row.email,link,kind:"signer"});
          if(sent?.accepted!==true)throw new Error("Payment-sheet signer email was not accepted by SMTP.");
          row.invitationStatus="SENT";if(["PENDING","RESIGN_REQUIRED"].includes(String(row.status)))row.status="SENT";delivery={signerId:row.signerId,status:"SENT"};
        }catch(error){
          row.invitationStatus="FAILED";delivery={signerId:row.signerId,status:"FAILED",code:String(error?.code||"MAIL_DELIVERY_FAILED")};
        }
        await persistDispatchProgress();
        return delivery;
      });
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
      const authoriserTask=(async()=>{record.authoriserLinkDeliveryStatus=record.authoriserStatus==="ASSIGNED"?"NOT_SENT":"NOT_ASSIGNED";await persistDispatchProgress();})();
       const [deliveries]=await Promise.all([Promise.all(signerTasks),ownerTask,authoriserTask]);
      record.status=record.signers.every(row=>row.invitationStatus==="SENT")&&record.ownerCollectionLinkStatus==="SENT"?"INVITATIONS_SENT":"INVITATION_FAILURE";
      await appendAudit(record,{event:"PAYMENT_SHEET_INVITATIONS_DISPATCHED",actorUid:String(actor.uid),at:now().toISOString(),deliveries:deliveries.map(({signerId,status})=>({signerId,status})),ownerLinkStatus:record.ownerCollectionLinkStatus||"NOT_SENT",authoriserLinkStatus:record.authoriserLinkDeliveryStatus||"NOT_SENT",retry:retrying,signingMode:"PARALLEL"});
      await saveRecord(record);
      return {id,status:record.status,signers:deliveries,ownerCollectionLinkStatus:record.ownerCollectionLinkStatus,authoriserLinkStatus:record.authoriserLinkDeliveryStatus,signingMode:"PARALLEL"};
    },
    async replaceSignerInvitation({id,signerId,actor,sendLink,appUrl}) {
      const record=await getRecord(id),uid=String(actor?.uid||"");
      if(!uid||uid!==String(record.requesterUid||"")||uid!==String(record.documentOwnerUid||""))throw fail("Only the authenticated requester/document owner may replace a payee invitation.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      const row=(record.signers||[]).find(item=>String(item.signerId)===String(signerId));
      if(!row)throw fail("The payee row was not found.",404,"PAYMENT_SHEET_SIGNER_NOT_FOUND");
      if(["SIGNED","PAID","AUTHORISED","REJECTED"].includes(String(row.status)))throw fail("A completed or decided payee row cannot receive a replacement invitation.",409,"PAYMENT_SHEET_SIGNER_ALREADY_SIGNED");
      if(typeof sendLink!=="function")throw fail("Payment-sheet mail transport is unavailable.",503,"PAYMENT_SHEET_MAIL_UNAVAILABLE");
      const base=String(appUrl||"").replace(/\/$/,"");
      if(!/^https:\/\//i.test(base))throw fail("A secure application URL is required for payment-sheet links.",503,"PAYMENT_SHEET_APP_URL_UNAVAILABLE");
      const previousHash=String(row.tokenHash||""),tokenSecret=randomHex(32);
      const issued=await issueEmailSigningLink({envelopeId:id,signerId:row.signerId,email:row.email,now:now(),secret:tokenSecret});
      delete row.paymentInvitationExpiresAt;
      row.emailLinkTokenHistory=[...(row.emailLinkTokenHistory||[]),...(previousHash?[{tokenHash:previousHash,status:"replaced",replacedAt:now().toISOString()}]:[])].slice(-20);
      row.tokenHash=issued.record.tokenHash;row.emailHash=issued.record.emailHash;row.emailLinkStatus="issued";row.emailLinkRedeemedAt=null;row.emailLinkSessions=[];
      row.sessionTokenHash=null;row.sessionTokenStatus="revoked";row.sessionExpiresAt=null;
      const link=base+"/?emailSignToken="+encodeURIComponent("irpa-payment-signer."+id+"."+row.signerId+"."+issued.token);
      let deliveryStatus="FAILED";
      try{
        const sent=await sendLink({email:row.email,link,kind:"signer"});
        if(sent?.accepted!==true)throw new Error("Payment-sheet signer email was not accepted by SMTP.");
        row.invitationStatus="SENT";if(["PENDING","RESIGN_REQUIRED","REVOKED"].includes(String(row.status)))row.status="SENT";
        row.invitationLinkSentAt=now().toISOString();deliveryStatus="SENT";
      }catch(error){
        row.invitationStatus="FAILED";row.invitationFailureCode=String(error?.code||"MAIL_DELIVERY_FAILED");
      }
      await appendAudit(record,{event:"PAYMENT_SIGNER_INVITATION_REPLACED",actorUid:uid,signerId:row.signerId,at:now().toISOString(),previousTokenHash:previousHash||null,newTokenHash:issued.record.tokenHash,deliveryStatus});
      await saveRecord(record);
      return {ok:true,id,signerId:row.signerId,invitationStatus:row.invitationStatus,deliveryStatus};
    },
    async revokeSignerInvitation({id,signerId,actor}) {
      const record=await getRecord(id),uid=String(actor?.uid||"");
      if(!uid||uid!==String(record.requesterUid||"")||uid!==String(record.documentOwnerUid||""))throw fail("Only the authenticated requester/document owner may revoke a payee invitation.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      const row=(record.signers||[]).find(item=>String(item.signerId)===String(signerId));
      if(!row)throw fail("The payee row was not found.",404,"PAYMENT_SHEET_SIGNER_NOT_FOUND");
      if(["SIGNED","PAID","AUTHORISED","REJECTED"].includes(String(row.status)))throw fail("A completed or decided payee row cannot have its invitation revoked.",409,"PAYMENT_SHEET_SIGNER_ALREADY_SIGNED");
      const previousHash=String(row.tokenHash||"");
      row.emailLinkTokenHistory=[...(row.emailLinkTokenHistory||[]),...(previousHash?[{tokenHash:previousHash,status:"revoked",revokedAt:now().toISOString()}]:[])].slice(-20);
      row.tokenHash=null;row.emailLinkStatus="revoked";row.emailLinkRedeemedAt=null;row.emailLinkSessions=[];
      row.sessionTokenHash=null;row.sessionTokenStatus="revoked";row.sessionExpiresAt=null;row.invitationStatus="REVOKED";row.status="REVOKED";
      await appendAudit(record,{event:"PAYMENT_SIGNER_INVITATION_REVOKED",actorUid:uid,signerId:row.signerId,at:now().toISOString(),previousTokenHash:previousHash||null});
      await saveRecord(record);
      return {ok:true,id,signerId:row.signerId,invitationStatus:"REVOKED"};
    },

    async openAuthoriser({id,token,actorUid}) {
      const record=await getRecord(id),parts=String(token||"").split(".");
      const authenticatedUid=String(actorUid||"");
      if(!authenticatedUid||authenticatedUid!==String(record.authoriserUid||""))throw fail("The signed-in account does not match the assigned Payment Sheet authoriser.",403,"PAYMENT_SHEET_NOMINATED_AUTHORISER_MISMATCH");
      if(authenticatedUid===String(record.requesterUid||""))throw fail("The requester cannot authorise their own Payment Sheet.",403,"PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");
      if(record.authoriserStatus!=="ASSIGNED"||!record.authoriserUid||parts.length!==2||parts[0]!==id||!/^[a-f0-9]{64}$/i.test(parts[1]))throw fail("This authoriser invitation is unavailable.",403,"PAYMENT_SHEET_AUTHORISER_LINK_INVALID");
      if(!["issued","opened"].includes(String(record.authoriserTokenStatus||"")))throw fail("This authoriser invitation has been decided, replaced or revoked.",410,"PAYMENT_SHEET_AUTHORISER_LINK_REDEEMED");
      const suppliedHash=await sha256Hex(new TextEncoder().encode(parts[1]));
      if(suppliedHash!==String(record.authoriserTokenHash||""))throw fail("This authoriser invitation is invalid or has been replaced.",401,"PAYMENT_SHEET_AUTHORISER_LINK_INVALID");
      const sessionSecret=randomHex(32),sessionToken=id+".authoriser."+sessionSecret,sessionHash=await sha256Hex(new TextEncoder().encode(sessionSecret));
      record.authoriserTokenStatus="opened";record.authoriserTokenRedeemedAt=null;
      record.authoriserSessionTokenHash=sessionHash;record.authoriserSessionExpiresAt=null;record.authoriserSessionStatus="active";
      await appendAudit(record,{event:"PAYMENT_AUTHORISER_AUTHENTICATED_SESSION_OPENED",actorUid:authenticatedUid,actorIdentityType:"AUTHENTICATED_EMPLOYEE",at:now().toISOString()});
      await saveRecord(record);
      return {ok:true,id,title:record.title,period:record.period,status:record.status,authoriser:{uid:record.authoriserUid,email:record.authoriserEmail,authorityRole:record.authoriserAuthorityRole||null},sessionToken,sessionExpiresAt:null,rows:(record.signers||[]).filter(row=>row.status==="SIGNED"&&row.confirmed===true&&row.flagged!==true).map(row=>({signerId:row.signerId,signerName:row.signerName,amount:row.amount,currency:row.currency,signedAt:row.signedAt||null}))};
    },
    async authoriserSessionIdentity({id,sessionToken}) {
      const record=await getRecord(id),parts=String(sessionToken||"").split(".");
      const valid=parts.length===3&&parts[0]===id&&parts[1]==="authoriser"&&/^[a-f0-9]{64}$/i.test(parts[2])&&await sha256Hex(new TextEncoder().encode(parts[2]))===String(record.authoriserSessionTokenHash||"");
      if(!valid||record.authoriserSessionStatus!=="active")throw fail("The authoriser item session is invalid or revoked.",403,"PAYMENT_SHEET_AUTHORISER_SESSION_FORBIDDEN");
      return {uid:String(record.authoriserUid||""),email:String(record.authoriserEmail||"")};
    },
    async authoriserRowsForSession({id,sessionToken}) {
      const record=await getRecord(id),parts=String(sessionToken||"").split(".");
      const valid=parts.length===3&&parts[0]===id&&parts[1]==="authoriser"&&/^[a-f0-9]{64}$/i.test(parts[2])&&await sha256Hex(new TextEncoder().encode(parts[2]))===String(record.authoriserSessionTokenHash||"");
      if(!valid||record.authoriserSessionStatus!=="active")throw fail("The authoriser item session is invalid or revoked.",403,"PAYMENT_SHEET_AUTHORISER_SESSION_FORBIDDEN");
      return {ok:true,id,rows:(record.signers||[]).filter(row=>row.status==="SIGNED"&&row.confirmed===true&&row.flagged!==true).map(row=>({signerId:row.signerId,signerName:row.signerName,amount:row.amount,currency:row.currency,signedAt:row.signedAt||null}))};
    },
    async openSigner({id,signerId,token}) {
      const record=await getRecord(id),row=record.signers.find(item=>item.signerId===String(signerId));
      if(!row||row.invitationStatus!=="SENT")throw fail("This signer invitation is unavailable.",403,"PAYMENT_SHEET_SIGNER_IDENTITY_FORBIDDEN");
      if(row.emailHash&&await sha256Hex(new TextEncoder().encode(clean(row.email).toLowerCase()))!==String(row.emailHash))throw fail("The invitation recipient no longer matches the email address recorded when the link was issued.",403,"PAYMENT_SHEET_SIGNER_IDENTITY_FORBIDDEN");
      if(["SIGNED","PAID","AUTHORISED","REJECTED"].includes(String(row.status)))throw fail("This payment row has already been signed. Signed document copies are available only to the document owner, never to a signer.",409,"PAYMENT_SHEET_SIGNER_ALREADY_SIGNED");
      // Before the reusable-link lifecycle, opening an unsigned Payment Sheet row set emailLinkStatus="redeemed". Treat that legacy state as opened only while the payee row is still unsigned; revoked/replaced links remain rejected by the status and current-token-hash checks.
      const legacyRedeemedUnsigned=String(row.emailLinkStatus||"")==="redeemed"&&["PENDING","SENT","RESIGN_REQUIRED"].includes(String(row.status||"").toUpperCase());
      const invitationState=legacyRedeemedUnsigned?"opened":String(row.emailLinkStatus||"");
      if(!["issued","opened"].includes(invitationState))throw fail("This invitation has already been redeemed or revoked. Request a replacement link.",410,"PAYMENT_SHEET_SIGNER_LINK_REDEEMED");
      let inspected;
      try{
        inspected=await inspectEmailSigningLink({token,envelope:{id,status:"InProgress"},signer:{id:row.signerId,status:row.status,identityType:"email-link",tokenHash:row.tokenHash,emailLinkStatus:invitationState,emailLinkTokenHistory:row.emailLinkTokenHistory||[]},now:now()});
      }catch(error){
        const tokenParts=String(token||"").split(".");
        if(tokenParts.length!==3||tokenParts[0]!==id||tokenParts[1]!==String(row.signerId))throw fail("This signer invitation is not assigned to this payee row.",403,"PAYMENT_SHEET_SIGNER_IDENTITY_FORBIDDEN");
        throw fail("This signer invitation is invalid, replaced or unavailable.",401,"PAYMENT_SHEET_SIGNER_LINK_INVALID");
      }
      if(!inspected.ok)throw fail("This signer invitation is unavailable.",401,"PAYMENT_SHEET_SIGNER_LINK_INVALID");
      delete row.paymentInvitationExpiresAt;
      const session=createFreshSigningSession({envelopeId:id,signerId:row.signerId});
      const sessionHash=await sha256Hex(new TextEncoder().encode(session.secret)),sessionOpenedAt=now().toISOString();
      row.emailLinkStatus="opened";
      row.emailLinkOpenedAt=sessionOpenedAt;
      delete row.emailLinkRedeemedAt;
      row.emailLinkSessions=[{tokenHash:sessionHash,status:"active",createdAt:sessionOpenedAt,expiresAt:null}];
      row.sessionTokenHash=sessionHash;row.sessionExpiresAt=null;row.sessionTokenStatus="active";
      await appendAudit(record,{event:"PAYMENT_SIGNER_BEARER_LINK_OPENED",actorIdentityType:"PAYMENT_SIGNER_BEARER",signerId:row.signerId,at:sessionOpenedAt});
      await saveRecord(record);
      const particulars=row.particularsCiphertext?await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}):null;
      return {ok:true,id,signer:{signerId:row.signerId,name:row.signerName,status:row.status,signatureField:row.signatureField,amount:row.amount,dailyAmount:row.dailyAmount,days:row.days,currency:row.currency,paymentMethod:row.paymentMethod,particularsMode:row.particularsMode,particulars,particularsVersion:Number(row.particularsVersion||0),particularsReady:Boolean(row.particularsCiphertext),sessionToken:session.token,sessionExpiresAt:null}};
    },
    async signerCopyForSession({id,signerId,sessionToken}) {
      const record=await getRecord(id),row=record.signers.find(item=>item.signerId===String(signerId));
      if(["SIGNED","PAID","AUTHORISED","REJECTED"].includes(String(row?.status)))throw fail("A signer cannot retrieve a payment-sheet PDF after signing.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      const parts=String(sessionToken||"").split(".");
      const valid=parts.length===3&&parts[0]===id&&parts[1]===String(signerId)&&await sha256Hex(new TextEncoder().encode(parts[2]))===String(row?.sessionTokenHash||"");
      if(!row||!valid||row.sessionTokenStatus!=="active"||!row.sessionTokenHash)throw fail("This signer copy is unavailable to this active item-scoped session.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      const asset=record.signerCopies.find(item=>item.signerId===row.signerId);
      if(!asset||asset.originalHash!==record.originalHash)throw fail("Signer-copy source hash binding failed.",409,"PAYMENT_SHEET_HASH_BINDING_FAILED");
      const bytes=await privateGet(asset.storageId);
      if(await sha256Hex(bytes)!==asset.copyHash)throw fail("Signer-copy integrity check failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
      await appendReadAudit(record,{event:isStructuredPaymentSheet(record)?"PAYMENT_SIGNER_COPY_READ":"PAYMENT_SIGNER_MASKED_COPY_READ",actorOffice:"ASSIGNED_SIGNER",actorIdentityType:"PAYMENT_SIGNER_BEARER",capacity:"ITEM_SCOPED_SESSION"});
      return {bytes,hash:asset.copyHash};
    },
    async signPaymentRow({id,signerId,sessionToken,signature,consent,confirmParticulars=false,particularsVersion,sendOwnerNotice,appUrl}) {
      if(consent!==true)throw fail("Consent to sign electronically is required.",400,"PAYMENT_SHEET_SIGN_CONSENT_REQUIRED");
      if(confirmParticulars!==true)throw fail("Confirm that your payment particulars are correct before signing.",400,"PAYMENT_SHEET_PARTICULARS_CONFIRMATION_REQUIRED");
      const record=await getRecord(id),index=record.signers.findIndex(item=>item.signerId===String(signerId));
      if(index<0)throw fail("Signer assignment not found.",404,"PAYMENT_SHEET_SIGNER_NOT_FOUND");
      const row=record.signers[index],parts=String(sessionToken||"").split(".");
      const valid=parts.length===3&&parts[0]===id&&parts[1]===String(signerId)&&await sha256Hex(new TextEncoder().encode(parts[2]))===String(row.sessionTokenHash||"");
      if(!valid||row.sessionTokenStatus!=="active"||!row.sessionTokenHash)throw fail("An active item-scoped signer session is required.",403,"PAYMENT_SHEET_SIGN_SESSION_FORBIDDEN");
      if(["SIGNED","PAID","AUTHORISED","REJECTED"].includes(String(row.status)))throw fail("This signer row has already been signed or decided. A second signature is not permitted.",409,"PAYMENT_SHEET_SIGN_ALREADY_USED");
      if(!["PENDING","SENT","RESIGN_REQUIRED"].includes(String(row.status)))throw fail("This signer row is not awaiting a signature.",409,"PAYMENT_SHEET_SIGN_STATE");
      if(!row.particularsCiphertext)throw fail("Payment particulars must be entered before signing.",409,"PAYMENT_SHEET_PARTICULARS_REQUIRED");
      if(Number(particularsVersion)!==Number(row.particularsVersion||0))throw fail("Payment particulars changed. Refresh and review them again before signing.",409,"PAYMENT_PARTICULARS_CHANGED");
      const at=now().toISOString(),structured=isStructuredPaymentSheet(record),placementVersion=structured&&Number(row.signaturePlacementVersion||0)>=STRUCTURED_PAYMENT_SHEET_PLACEMENT_VERSION,signedDate=placementVersion?formatPaymentSheetSignedAtEAT(at):at.slice(0,10),checked=await validateSignatureInput(signature),paymentParticulars=await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}),signedName=clean(paymentParticulars.accountName||paymentParticulars.registeredName).slice(0,80),asset=record.signerCopies.find(item=>item.signerId===row.signerId);
      if(!asset)throw fail("The private signer PDF is unavailable.",404,"PAYMENT_SHEET_ASSET_NOT_FOUND");
      const source=await privateGet(asset.storageId);
      if(await sha256Hex(source)!==asset.copyHash)throw fail("Signer-copy integrity check failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
      const pdf=stripPaymentPdfMetadata(await PDFDocument.load(source,{updateMetadata:false})),placement=placementVersion?getStructuredPayeePlacement(index):row,field=placement.signatureField||row.signatureField,page=pdf.getPages()[Number(field?.page||1)-1];
      if(!page)throw fail("The signature field references a missing page.",422,"PAYMENT_SHEET_SIGNATURE_FIELD_INVALID");
      const crop=page.getCropBox(),x=Number(field.x)*crop.width/100+crop.x,y=crop.y+crop.height-(Number(field.y)+Number(field.height))*crop.height/100,w=Number(field.width)*crop.width/100,h=Number(field.height)*crop.height/100;
      if(checked.type==="drawn"){
        const raw=checked.value.slice("data:image/png;base64,".length),bytes=Uint8Array.from(atob(raw),character=>character.charCodeAt(0)),image=await pdf.embedPng(bytes),scale=Math.min(w/image.width,h/image.height),width=image.width*scale,height=image.height*scale;
        page.drawImage(image,{x:x+(w-width)/2,y:y+(h-height)/2,width,height});
      }else{
        const font=await pdf.embedFont(StandardFonts.HelveticaOblique);
        if(placementVersion)drawPaymentSheetTextField(page,field,checked.value,font,{maxFontSize:18,minFontSize:5});
        else{const size=Math.max(7,Math.min(18,h*0.6));page.drawText(checked.value,{x,y:y+Math.max(1,(h-size)/2),size,font,maxWidth:w,color:rgb(0,0,0)});}
      }
      const textFont=await pdf.embedFont(StandardFonts.Helvetica);
      const drawTextField=(targetField,value)=>{if(!targetField||!String(value||"").trim())return;const box=page.getCropBox(),tx=Number(targetField.x)*box.width/100+box.x,ty=box.y+box.height-(Number(targetField.y)+Number(targetField.height))*box.height/100,tw=Number(targetField.width)*box.width/100,th=Number(targetField.height)*box.height/100,size=Math.max(6,Math.min(9,th*.72));page.drawText(String(value).slice(0,80),{x:tx,y:ty+Math.max(1,(th-size)/2),size,font:textFont,maxWidth:tw,color:rgb(0,0,0)});};
      if(placementVersion){drawPaymentSheetTextField(page,placement.nameField||row.nameField,signedName,textFont);drawPaymentSheetTextField(page,placement.dateField||row.dateField,signedDate,textFont);}
      else{drawTextField(row.nameField,signedName);drawTextField(row.dateField,signedDate);}
      stripPaymentPdfMetadata(pdf);
      const signedBytes=new Uint8Array(await pdf.save({useObjectStreams:false,addDefaultPage:false,updateMetadata:false}));
      if(signedBytes.length>15*1024*1024)throw fail("Signed payment-sheet copy exceeds the 15 MB limit.",413,"PAYMENT_SHEET_SIGNED_COPY_TOO_LARGE");
      const signedHash=await sha256Hex(signedBytes),signaturePayload=new TextEncoder().encode(JSON.stringify({type:checked.type,value:checked.value,signerName:signedName,signedDate}));
      const previousCompiledStorageId=record.compiledSheetStorageId||null;
      const previousRequesterPaymentDetailsStorageId=row.requesterPaymentDetailsStorageId||null;
      let signedStorageId=null,signatureStorageId=null,requesterPaymentDetailsStorageId=null,requesterPaymentDetailsHash=null,compiled=null;
      try{
        const [requesterPaymentDetailsBytes,signatureHash]=await Promise.all([
          createRequesterPaymentDetailsPdf({record,row,particulars:paymentParticulars}),
          sha256Hex(checked.value)
        ]);
        requesterPaymentDetailsHash=await sha256Hex(requesterPaymentDetailsBytes);
        const storedArtifacts=await Promise.allSettled([
          privatePut("payment-sheets/"+id+"/signers/"+row.signerId+"/signed.pdf",signedBytes,"application/pdf",isStructuredPaymentSheet(record)?null:undefined),
          privatePut("payment-sheets/"+id+"/signers/"+row.signerId+"/requester-payment-details.pdf",requesterPaymentDetailsBytes,"application/pdf",isStructuredPaymentSheet(record)?null:undefined),
          privatePut("payment-sheets/"+id+"/signers/"+row.signerId+"/signature.json",signaturePayload,"application/json",isStructuredPaymentSheet(record)?null:undefined)
        ]);
        for(let artifactIndex=0;artifactIndex<storedArtifacts.length;artifactIndex++){
          const result=storedArtifacts[artifactIndex];
          if(result.status==="fulfilled"){
            if(artifactIndex===0)signedStorageId=result.value;
            else if(artifactIndex===1)requesterPaymentDetailsStorageId=result.value;
            else signatureStorageId=result.value;
          }
        }
        const failedArtifact=storedArtifacts.find(result=>result.status==="rejected");
        if(failedArtifact)throw Object.assign(new Error("One or more signed Payment Sheet assets could not be saved."),{code:"PAYMENT_SHEET_STORAGE_UNAVAILABLE",cause:failedArtifact.reason});
        Object.assign(row,markEmailSignerSigned(row,at),{
          status:"SIGNED",confirmed:true,signedAt:at,signerName:signedName,signatureType:checked.type,
          signatureHash,signedHash,signedStorageId,signatureStorageId,
          requesterPaymentDetailsStorageId,requesterPaymentDetailsHash,
          sessionTokenHash:null,sessionExpiresAt:null,sessionTokenStatus:"used"
        });
        if(isStructuredPaymentSheet(record))updateStructuredPaymentSheetStatus(record);else record.status=record.signers.every(item=>item.status==="SIGNED"||item.status==="PAID")?"SIGNED":"IN_PROGRESS";
        const rebuildCompiledFromSource=row.status==="SIGNED"&&record.signers[index].signatureHistory?.length>0;
        compiled=await buildCompiledSheet(record,rebuildCompiledFromSource?{}:{baseStorageId:previousCompiledStorageId||record.originalStorageId,signerIds:[row.signerId]});
        record.compiledSheetStorageId=compiled.storageId;record.compiledSheetHash=compiled.hash;record.compiledSheetUpdatedAt=at;
        await appendAudit(record,{event:"PAYMENT_SIGNER_SIGNED",actorIdentityType:"PAYMENT_SIGNER_BEARER",signerId:row.signerId,at,signedHash,compiledSheetHash:compiled.hash});
        await saveRecord(record);
        if(previousCompiledStorageId&&previousCompiledStorageId!==compiled.storageId){try{await storage.delete?.(previousCompiledStorageId);}catch{/* A committed signing operation must not be rolled back by best-effort stale-snapshot cleanup. */}}
        if(previousRequesterPaymentDetailsStorageId&&previousRequesterPaymentDetailsStorageId!==requesterPaymentDetailsStorageId){try{await storage.delete?.(previousRequesterPaymentDetailsStorageId);}catch{/* Retain the committed signing state if stale detail cleanup fails. */}}
      }catch(error){
        for(const storageId of [signedStorageId,signatureStorageId,requesterPaymentDetailsStorageId,compiled?.storageId].filter(Boolean))await storage.delete?.(storageId).catch?.(()=>{});
        throw error;
      }
      let notificationStatus="NOT_CONFIGURED";
      const requesterNoticeAt=now().toISOString();
      const requesterNoticeAttempts=Number(row.requesterNotice?.attempts||0);
      if(typeof sendOwnerNotice==="function"){
        const link=buildRequesterRegisterLink(appUrl,id);
        try{
          const sent=await sendOwnerNotice({email:record.requesterEmail||record.ownerCollectionEmail,link,kind:"requester-notice"});
          if(sent?.accepted!==true)throw new Error("Requester notification was not accepted by SMTP.");
          notificationStatus="SENT";
          row.requesterNotice={status:"SENT",attempts:requesterNoticeAttempts+1,lastAttemptAt:requesterNoticeAt,sentAt:requesterNoticeAt,lastErrorCode:null};
          await appendAudit(record,{event:"PAYMENT_REQUESTER_NOTIFIED",actorIdentityType:"PAYMENT_SIGNER_BEARER",signerId:row.signerId,at:requesterNoticeAt});
        }catch(error){
          notificationStatus="FAILED";
          row.requesterNotice={status:"FAILED",attempts:requesterNoticeAttempts+1,lastAttemptAt:requesterNoticeAt,sentAt:null,lastErrorCode:String(error?.code||"MAIL_DELIVERY_FAILED")};
          await appendAudit(record,{event:"PAYMENT_REQUESTER_NOTIFICATION_FAILED",actorIdentityType:"PAYMENT_SIGNER_BEARER",signerId:row.signerId,at:requesterNoticeAt,code:String(error?.code||"MAIL_DELIVERY_FAILED")});
        }
      }else{
        row.requesterNotice={status:"NOT_CONFIGURED",attempts:requesterNoticeAttempts,lastAttemptAt:requesterNoticeAt,sentAt:null,lastErrorCode:"REQUESTER_NOTICE_TRANSPORT_UNAVAILABLE"};
      }
      const authoriserNotificationStatus="NOT_SENT";
      if(isStructuredPaymentSheet(record))row.authoriserNotice={status:"NOT_SENT",attempts:Number(row.authoriserNotice?.attempts||0),lastAttemptAt:null,sentAt:null,authoriserUid:null,authoriserEmail:null,lastErrorCode:null};
      await saveRecord(record);
      return {ok:true,status:row.status,allSigned:isStructuredPaymentSheet(record)?record.signers.every(item=>["SIGNED","AUTHORISED","REJECTED"].includes(String(item.status))):record.status==="SIGNED",signedAt:at,notificationStatus,authoriserNotificationStatus,compiledSheetHash:record.compiledSheetHash};
    },
    async requesterSignedDocument({id,signerId,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid))throw fail("Only the requester may retrieve a signed payment document.",403,"PAYMENT_REQUESTER_SIGNED_DOCUMENT_FORBIDDEN");
      assertTemporaryAccess(record,"REQUESTER");
      const row=record.signers.find(item=>item.signerId===String(signerId));
      if(!row||!["SIGNED","PAID","AUTHORISED","REJECTED"].includes(String(row.status))||!row.signedStorageId)throw fail("The signed payment document is not available.",404,"PAYMENT_REQUESTER_SIGNED_DOCUMENT_UNAVAILABLE");
      const bytes=await privateGet(row.signedStorageId);
      if(await sha256Hex(bytes)!==String(row.signedHash||""))throw fail("The signed payment document failed its integrity check.",409,"PAYMENT_REQUESTER_SIGNED_DOCUMENT_HASH_MISMATCH");
      await appendReadAudit(record,{event:"PAYMENT_REQUESTER_SIGNED_DOCUMENT_READ",actorOffice:"REQUESTER",actorUid:actor?.uid,capacity:"REQUESTER"});
      return {bytes,hash:row.signedHash,signerId:row.signerId};
    },
    async requesterPaymentDetailsDocument({id,signerId,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid))throw fail("Only the requester may retrieve payment particulars.",403,"PAYMENT_REQUESTER_PAYMENT_DETAILS_FORBIDDEN");
      assertTemporaryAccess(record,"REQUESTER");
      const row=record.signers.find(item=>item.signerId===String(signerId));
      if(!row||!["SIGNED","PAID","AUTHORISED","REJECTED"].includes(String(row.status))||row.confirmed!==true||row.flagged===true||!row.requesterPaymentDetailsStorageId)throw fail("The Gateway payment particulars document is not available until the signer has signed and confirmed the details.",404,"PAYMENT_REQUESTER_PAYMENT_DETAILS_UNAVAILABLE");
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
      if(requester)assertTemporaryAccess(record,"REQUESTER");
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
      return {ok:true,id:record.id,title:record.title,period:record.period,status:record.status,role:oversightRole,rows:record.signers.map(row=>({signerId:row.signerId,signerName:row.signerName,status:row.status,paymentMethod:METHODS.has(clean(row.paymentMethod).toLowerCase())?clean(row.paymentMethod).toLowerCase():null,methodAssignmentAvailable:row.status==="PENDING"&&!clean(row.paymentMethod)&&!row.particularsCiphertext,signedAt:row.signedAt||null,paidAt:row.paidAt||null,archiveAvailable:row.status==="AUTHORISED"&&Boolean(row.paymentArchive?.storageId&&row.paymentArchive?.hash)})),comments:(record.audit||[]).filter(event=>event.event==="PAYMENT_DIO_COMMENT_ADDED").map(event=>({actorUid:event.actorUid,at:event.at,comment:event.comment}))};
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
    async markAuthoriserUnavailable({id,actor,reasonCode="PAYMENT_SHEET_ED_DELEGATION_REQUIRED"}) {
      const record=await getRecord(id),uid=String(actor?.uid||"");
      if(isLegacyPaymentSheetAuthoriserRoute(record)&&record.authoriserLinkDeliveryStatus==="SENT")throw fail("This earlier-sent Payment Sheet is read-only pending owner review. No record has been changed.",409,"PAYMENT_SHEET_LEGACY_AUTHORISER_ROUTE_READ_ONLY");
      if(!uid||uid!==String(record.requesterUid||"")||uid!==String(record.documentOwnerUid||""))throw fail("Only the authenticated requester may replace the Payment Sheet authoriser.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      if(isLegacyPaymentSheetAuthoriserRoute(record)&&record.authoriserLinkDeliveryStatus==="SENT")throw fail("This earlier-sent Payment Sheet is read-only pending owner review. No record has been changed.",409,"PAYMENT_SHEET_LEGACY_AUTHORISER_ROUTE_READ_ONLY");
      if((record.signers||[]).some(row=>["AUTHORISED","REJECTED"].includes(String(row.status))))throw fail("The authoriser cannot be changed after a signer-row decision has been recorded.",409,"PAYMENT_SHEET_AUTHORISER_ALREADY_DECIDED");
      if(record.authoriserUid)await clearAuthoriserAssignment(record,{reasonCode,actorUid:uid});
      await saveRecord(record);
      return {ok:true,id:record.id,authoriserStatus:record.authoriserStatus||"NOT_FOUND",reasonCode:String(reasonCode)};
    },
    async revokeAuthoriserAssignment({id,actor}) {
      const record=await getRecord(id),uid=String(actor?.uid||"");
      if(!uid||uid!==String(record.requesterUid||"")||uid!==String(record.documentOwnerUid||""))throw fail("Only the authenticated requester may revoke the Payment Sheet authoriser link.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      if(isLegacyPaymentSheetAuthoriserRoute(record)&&record.authoriserLinkDeliveryStatus==="SENT")throw fail("This earlier-sent Payment Sheet is read-only pending owner review. No record has been changed.",409,"PAYMENT_SHEET_LEGACY_AUTHORISER_ROUTE_READ_ONLY");
      if((record.signers||[]).some(row=>["AUTHORISED","REJECTED"].includes(String(row.status))))throw fail("The authoriser cannot be revoked after a signer-row decision has been recorded.",409,"PAYMENT_SHEET_AUTHORISER_ALREADY_DECIDED");
      if(!record.authoriserUid||record.authoriserStatus!=="ASSIGNED")throw fail("There is no active authoriser assignment to revoke.",409,"PAYMENT_SHEET_AUTHORISER_NOT_ASSIGNED");
      await clearAuthoriserAssignment(record,{reasonCode:"PAYMENT_SHEET_AUTHORISER_REVOKED_BY_REQUESTER",actorUid:uid});
      await appendAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_LINK_REVOKED_BY_REQUESTER",actorUid:uid,at:now().toISOString()});
      await saveRecord(record);
      return {ok:true,id:record.id,authoriserStatus:"NOT_FOUND",authoriserLinkDeliveryStatus:"NOT_ASSIGNED",revoked:true};
    },
    async assignAuthoriser({id,actor,email,reason="",authoriserResolution=null,sendLink,appUrl}) {
      const record=await getRecord(id),uid=String(actor?.uid||""),nextEmail=clean(email).toLowerCase();
      if(!uid||uid!==String(record.requesterUid||"")||uid!==String(record.documentOwnerUid||""))throw fail("Only the authenticated requester may assign the Payment Sheet authoriser.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      if(isLegacyPaymentSheetAuthoriserRoute(record)&&record.authoriserLinkDeliveryStatus==="SENT")throw fail("This earlier-sent Payment Sheet is read-only pending owner review. No record has been changed.",409,"PAYMENT_SHEET_LEGACY_AUTHORISER_ROUTE_READ_ONLY");
      if((record.signers||[]).some(row=>["AUTHORISED","REJECTED"].includes(String(row.status))))throw fail("The authoriser cannot be changed after a signer-row decision has been recorded.",409,"PAYMENT_SHEET_AUTHORISER_ALREADY_DECIDED");
      const assignmentReason=clean(reason)||"Requester-selected for Payment Sheet authorisation.";if(assignmentReason.length>2000)throw fail("The authoriser selection reason must not exceed 2,000 characters.",422,"PAYMENT_SHEET_AUTHORISER_ASSIGNMENT_REASON_INVALID");
      if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(nextEmail)||nextEmail.length>254)throw fail("Enter a valid authoriser email address.",422,"PAYMENT_SHEET_AUTHORISER_EMAIL_REQUIRED");
      if((record.signers||[]).some(row=>["AUTHORISED","REJECTED"].includes(String(row.status))))throw fail("The authoriser cannot be changed after a signer-row decision has been recorded.",409,"PAYMENT_SHEET_AUTHORISER_ALREADY_DECIDED");
      const blocked=(record.authoriserBlockedEmails||[]).some(item=>String(item.email||"").trim().toLowerCase()===nextEmail);
      if(blocked)throw fail("This email was already rejected as an authoriser for this payment session. Enter a different registered ED delegate; the rejected address is blocked for this sheet.",409,"PAYMENT_SHEET_AUTHORISER_EMAIL_BLOCKED");
      const nomination=authoriserResolution?.authorised===true&&String(authoriserResolution.email||"").toLowerCase()===nextEmail?authoriserResolution:null;
      if(!nomination)throw fail("The selected email does not resolve to the current Executive Director or an active ED-issued delegate. Choose a currently delegated authoriser.",422,String(authoriserResolution?.reasonCode||"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"));
      if(String(nomination.uid||"")===uid){
        await appendAudit(record,{event:"PAYMENT_SHEET_SELF_AUTHORISATION_BLOCKED",actorUid:uid,requestedAuthoriserUid:String(nomination.uid||""),at:now().toISOString(),reasonCode:"PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN"});
        await saveRecord(record);
        throw fail("The requester cannot authorise their own Payment Sheet. Choose another current ED-authorised person.",403,"PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");
      }
      if(nomination.testAccount===true&&String(record.dataMode||record.recordOrigin||"").toUpperCase()!=="TRIAL"){
        await appendAudit(record,{event:"PAYMENT_SHEET_TEST_ACCOUNT_ACTUAL_DATA_BLOCKED",actorUid:uid,requestedAuthoriserUid:String(nomination.uid||""),at:now().toISOString(),dataMode:String(record.dataMode||record.recordOrigin||"")});
        await saveRecord(record);
        throw fail("A TEST authoriser account may be assigned only to a TRIAL Payment Sheet.",403,"PAYMENT_SHEET_TEST_ACCOUNT_ACTUAL_DATA_FORBIDDEN");
      }
      record.authoriserEmail=nextEmail;
      record.authoriserStatus="ASSIGNED";
      record.authoriserUid=nomination.uid;
      record.authoriserAuthorityRole=nomination.authorityRole||null;
      record.authoriserEdUid=nomination.edUid||null;
      record.authoriserDelegationId=nomination.delegationId||null;
      record.authoriserTokenHash=null;record.authoriserTokenStatus="not_issued";record.authoriserTokenExpiresAt=null;
      record.authoriserSessionTokenHash=null;record.authoriserSessionStatus="revoked";record.authoriserSessionExpiresAt=null;
      record.authoriserSubmittedSignerIds=[];
      record.authoriserAccessDeclaration=null;
       const linkStatus="NOT_SENT";
       record.authoriserLinkDeliveryStatus=linkStatus;record.authoriserLinkSentAt=null;record.authoriserLinkFailureCode=null;
       const noticeAt=now().toISOString();
       for(const row of (record.signers||[]).filter(item=>String(item.status)==="SIGNED"&&item.confirmed===true&&item.flagged!==true)){row.authoriserNotice={status:"NOT_SENT",attempts:Number(row.authoriserNotice?.attempts||0),lastAttemptAt:null,sentAt:null,authoriserUid:String(nomination.uid),authoriserEmail:nextEmail,lastErrorCode:null};}
       await appendAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_SELECTED",actorUid:uid,at:noticeAt,authoriserEmail:nextEmail,authoriserUid:nomination.uid,authoriserAuthorityRole:nomination.authorityRole||null,authoriserDelegationId:nomination.delegationId||null,assignmentReason,linkStatus});
       const requesterTest=record.requesterIdentity?.testAccount===true,authoriserTest=nomination.testAccount===true;
       if(requesterTest&&authoriserTest){
         const requesterTestOwner=String(record.requesterIdentity?.testOwnerUid||""),authoriserTestOwner=String(nomination.testOwnerUid||"");
         if(requesterTestOwner&&authoriserTestOwner){
           await appendAudit(record,{event:"PAYMENT_SHEET_TEST_ACCOUNTS_OWNER_COMPARISON",actorUid:uid,at:noticeAt,requesterUid:String(record.requesterUid||""),authoriserUid:String(nomination.uid||""),requesterTestAccount:true,authoriserTestAccount:true,testAccountsSameOwner:requesterTestOwner===authoriserTestOwner,dataMode:String(record.dataMode||record.recordOrigin||"")});
         }else{
           await appendAudit(record,{event:"PAYMENT_SHEET_TEST_ACCOUNT_OWNER_LINK_UNVERIFIED",actorUid:uid,at:noticeAt,requesterUid:String(record.requesterUid||""),authoriserUid:String(nomination.uid||""),requesterTestAccount:true,authoriserTestAccount:true,dataMode:String(record.dataMode||record.recordOrigin||"")});
         }
       }
      await saveRecord(record);
      return {ok:true,id:record.id,authoriserEmail:nextEmail,authoriserStatus:"ASSIGNED",authoriserAssigned:true,authoriserAuthorityRole:nomination.authorityRole||null,authoriserLinkStatus:linkStatus,reasonCode:null};
    },
    async sendAuthoriserForAuthorization({id,actor,signerIds,authoriserResolution=null,requesterDeclaration=null,checkedBy="",sendLink,appUrl}) {
      const record=await getRecord(id),uid=String(actor?.uid||"");
      if(!uid||uid!==String(record.requesterUid||"")||uid!==String(record.documentOwnerUid||""))throw fail("Only the authenticated requester may send this Payment Sheet for authorisation.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      if(requesterDeclaration?.accepted!==true||String(requesterDeclaration.version||"")!==PAYMENT_SHEET_REQUESTER_CHECK_VERSION||String(requesterDeclaration.text||"")!==PAYMENT_SHEET_REQUESTER_CHECK_TEXT)throw fail("The requester must declare that the returned signed Payment Sheet and its particulars have been reviewed before requesting authorisation.",428,"PAYMENT_SHEET_REQUESTER_CHECK_REQUIRED");
      const checkedByValue=clean(checkedBy).replace(/\s+/g," ");
      if(checkedByValue.length<3||checkedByValue.length>160)throw fail("Enter the checked-by name and position (3–160 characters).",422,"PAYMENT_SHEET_CHECKED_BY_REQUIRED");
      if(isLegacyPaymentSheetAuthoriserRoute(record)&&record.authoriserLinkDeliveryStatus==="SENT")throw fail("This earlier-sent Payment Sheet is read-only pending owner review. No record has been changed.",409,"PAYMENT_SHEET_LEGACY_AUTHORISER_ROUTE_READ_ONLY");
      if(!Array.isArray(signerIds)||signerIds.length<1||signerIds.length>100)throw fail("Select one or more signed payee rows before sending for authorisation.",422,"PAYMENT_SHEET_SIGNER_ROWS_REQUIRED");
      const selectedIds=signerIds.map(value=>clean(value));
      if(selectedIds.some(value=>!value)||new Set(selectedIds).size!==selectedIds.length)throw fail("Selected signer row identifiers must be non-empty and unique.",422,"PAYMENT_SHEET_SIGNER_SELECTION_INVALID");
      const selectedRows=selectedIds.map(signerId=>(record.signers||[]).find(row=>String(row.signerId)===signerId));
      if(selectedRows.some(row=>!row))throw fail("A selected signer row does not belong to this Payment Sheet.",404,"PAYMENT_SHEET_SIGNER_NOT_FOUND");
      for(const row of selectedRows){
       if(row.status!=="SIGNED"||row.confirmed!==true||row.flagged===true||!row.signedStorageId||!/^[a-f0-9]{64}$/i.test(String(row.signedHash||"")))throw fail("Only complete, confirmed and unflagged signed payee rows may be sent for authorisation.",409,"PAYMENT_SHEET_ROW_NOT_READY_FOR_AUTHORISATION");
       const bytes=await privateGet(row.signedStorageId);
       if(!(bytes instanceof Uint8Array)||bytes.length<5||String.fromCharCode(...bytes.subarray(0,5))!=="%PDF-"||await sha256Hex(bytes)!==String(row.signedHash).toLowerCase())throw fail("A selected signed payee row failed Gateway SHA-256 verification; no authoriser notice was sent.",409,"PAYMENT_SHEET_SIGNED_DOCUMENT_HASH_MISMATCH");
      }
      const requesterCheckAt=now().toISOString();
      record.requesterCheckDeclaration={accepted:true,version:PAYMENT_SHEET_REQUESTER_CHECK_VERSION,text:PAYMENT_SHEET_REQUESTER_CHECK_TEXT,checkedBy:checkedByValue,actorUid:uid,acceptedAt:requesterCheckAt,signerIds:[...selectedIds]};
      await appendAudit(record,{event:"PAYMENT_SHEET_REQUESTER_CHECK_DECLARATION_ACCEPTED",actorUid:uid,checkedBy:checkedByValue,at:requesterCheckAt,version:PAYMENT_SHEET_REQUESTER_CHECK_VERSION,signerIds:[...selectedIds]});
      if(record.authoriserStatus!=="ASSIGNED"||!record.authoriserUid||!record.authoriserEmail)throw fail("Select a current ED or ED delegate before sending for authorisation.",409,"PAYMENT_SHEET_AUTHORISER_NOT_SELECTED");
      const resend=record.authoriserLinkDeliveryStatus==="SENT";
      if(String(record.authoriserUid)===uid)throw fail("The requester cannot authorise their own Payment Sheet.",403,"PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");
      if(authoriserResolution?.testAccount===true&&String(record.dataMode||record.recordOrigin||"").toUpperCase()!=="TRIAL")throw fail("A TEST authoriser account may be assigned only to a TRIAL Payment Sheet.",403,"PAYMENT_SHEET_TEST_ACCOUNT_ACTUAL_DATA_FORBIDDEN");
       const current=authoriserResolution?.authorised===true&&String(authoriserResolution.uid||"")===String(record.authoriserUid)&&String(authoriserResolution.email||"").trim().toLowerCase()===String(record.authoriserEmail||"").trim().toLowerCase();
      if(!current){await clearAuthoriserAssignment(record,{reasonCode:String(authoriserResolution?.reasonCode||"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"),actorUid:uid});await saveRecord(record);throw fail("The selected authoriser is no longer the current ED or an active ED delegate. Select a currently delegated authoriser.",409,"PAYMENT_SHEET_AUTHORISER_ASSIGNMENT_STALE");}
      const base=String(appUrl||"").replace(/\/$/,"");
      if(typeof sendLink!=="function"||!/^https:\/\//i.test(base))throw fail("Authoriser delivery is unavailable; the selected authoriser remains unsent.",503,"PAYMENT_SHEET_AUTHORISER_DELIVERY_UNAVAILABLE");
      const link=base+"/?emailSignToken="+encodeURIComponent("irpa-payment-authoriser."+id);
      const at=now().toISOString();
      try{
       const sent=await sendLink({email:record.authoriserEmail,link,kind:"authoriser"});
       if(sent?.accepted!==true)throw new Error("The authoriser delivery service did not accept the request.");
      }catch(error){
       const code=String(error?.code||"PAYMENT_SHEET_AUTHORISER_DELIVERY_FAILED");
       record.authoriserLinkDeliveryStatus=resend?"SENT":"FAILED";record.authoriserLinkFailureCode=code;record.authoriserLinkLastAttemptAt=at;
       await appendAudit(record,{event:resend?"PAYMENT_SHEET_AUTHORISATION_EMAIL_RESEND_FAILED":"PAYMENT_SHEET_AUTHORISATION_EMAIL_SEND_FAILED",actorUid:uid,authoriserUid:String(record.authoriserUid),authoriserEmail:String(record.authoriserEmail),at,code,signerIds:selectedIds,previousLinkPreserved:resend});
       await saveRecord(record);
       throw fail(resend?"The reminder email failed; the previously sent authoriser link remains active. Retry the email.":"The authoriser email was not accepted. The assignment remains selected and unsent; retry when delivery is available.",503,"PAYMENT_SHEET_AUTHORISER_DELIVERY_FAILED");
      }
      record.authoriserRoutingVersion=PAYMENT_SHEET_AUTHORISER_ROUTING_VERSION;
      const submitted=new Set((Array.isArray(record.authoriserSubmittedSignerIds)?record.authoriserSubmittedSignerIds:[]).map(String));
      for(const signerId of selectedIds)submitted.add(signerId);
      record.authoriserSubmittedSignerIds=[...submitted];
      record.authoriserLinkDeliveryStatus="SENT";record.authoriserLinkSentAt=at;record.authoriserLinkLastAttemptAt=at;record.authoriserLinkFailureCode=null;
      record.authoriserLinkSendAttempts=Number(record.authoriserLinkSendAttempts||0)+1;
      for(const row of selectedRows){
       const attempts=Number(row.authoriserNotice?.attempts||0)+1;
       row.authoriserNotice={status:"SENT",attempts,lastAttemptAt:at,sentAt:at,authoriserUid:String(record.authoriserUid),authoriserEmail:String(record.authoriserEmail),lastErrorCode:null};
      }
      await appendAudit(record,{event:resend?"PAYMENT_SHEET_AUTHORISATION_EMAIL_RESENT":"PAYMENT_SHEET_SENT_FOR_AUTHORIZATION",actorUid:uid,authoriserUid:String(record.authoriserUid),authoriserEmail:String(record.authoriserEmail),at,signerIds:selectedIds,sendAttempt:record.authoriserLinkSendAttempts});
      await saveRecord(record);
      return {ok:true,id:record.id,authoriserStatus:"ASSIGNED",authoriserLinkDeliveryStatus:"SENT",sentAt:at,resend,sendAttempt:record.authoriserLinkSendAttempts,signerIds:selectedIds};
    },async acceptAuthoriserAccessDeclaration({id,actor,authority,declaration}) {
       const record=await getRecord(id),uid=assertCurrentAuthoriser(record,actor,authority);
       if(isLegacyPaymentSheetAuthoriserRoute(record))throw fail("This earlier-sent Payment Sheet is read-only pending owner review. No record has been changed.",409,"PAYMENT_SHEET_LEGACY_AUTHORISER_ROUTE_READ_ONLY");
       if(declaration?.accepted!==true||String(declaration.version||"")!==PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION||String(declaration.text||"")!==PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_TEXT)throw fail("Accept the Payment Sheet authorisation access-category declaration before opening this document.",422,"PAYMENT_SHEET_ACCESS_DECLARATION_REQUIRED");
       const acceptedAt=now().toISOString();
       record.authoriserAccessDeclaration={accepted:true,version:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION,text:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_TEXT,actorUid:uid,acceptedAt};
       await appendAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_ACCEPTED",actorUid:uid,at:acceptedAt,authoriserUid:uid,version:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION});
       await saveRecord(record);
       return {ok:true,accepted:true,acceptedAt};
     },
     async authorisationDocument({id,actor,authority}) {
       const record=await getRecord(id),uid=assertCurrentAuthoriser(record,actor,authority),declaration=record.authoriserAccessDeclaration;
       if(isLegacyPaymentSheetAuthoriserRoute(record))throw fail("This earlier-sent Payment Sheet is read-only pending owner review.",409,"PAYMENT_SHEET_LEGACY_AUTHORISER_ROUTE_READ_ONLY");
       if(declaration?.accepted!==true||declaration.version!==PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION||String(declaration.actorUid||"")!==uid)throw fail("Complete the Payment Sheet authorisation access-category declaration before opening this document.",428,"PAYMENT_SHEET_ACCESS_DECLARATION_REQUIRED");
       const temporaryAccessExpiresAt=assertTemporaryAccess(record,"AUTHORISER");
        const submittedRows=paymentSheetAuthoriserSentRows(record);
        const pendingRows=submittedRows.filter(row=>row.status==="SIGNED");
        const visibleRows=pendingRows.length?pendingRows:submittedRows;
        if(!visibleRows.length)throw fail("No requester-submitted signed payee rows are available for this Payment Sheet.",410,"PAYMENT_SHEET_AUTHORISER_REQUEST_COMPLETE");
       const rows=visibleRows.map(row=>({signerId:String(row.signerId),signerName:String(row.signerName||row.email||"Payee"),amount:row.amount,currency:row.currency||"TZS",signedAt:row.signedAt||null,decision:row.status,decidedAt:row.authorisation?.decidedAt||row.decisionAt||null,authorisationComment:row.authorisation?.reason||row.rejectionReason||"",authoriserName:row.authorisation?.authoriserName||"",authoriserTitle:row.authorisation?.authoriserTitle||"",canDecide:row.status==="SIGNED"&&row.authoriserNotice?.status==="SENT",authoriserNoticeStatus:row.authoriserNotice?.status||"NOT_RECORDED"}));
       await appendReadAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_DOCUMENT_OPENED",actorOffice:authority.authorityRole,actorUid:uid,capacity:authority.capacity});
       return {ok:true,authority:{authorityRole:authority.authorityRole,capacity:authority.capacity,displayName:authority.displayName,appointmentTitle:authority.appointmentTitle},task:{id:String(record.id),title:String(record.title||"Payment Sheet"),period:String(record.period||""),status:String(record.status||""),dataMode:String(record.dataMode||record.recordOrigin||""),temporaryAccessExpiresAt,requesterIdentity:record.requesterIdentity?{name:record.requesterIdentity.name,title:record.requesterIdentity.title,email:record.requesterIdentity.email}:null,readOnly:rows.every(row=>!row.canDecide),legacyReadOnly:false,rows}};
     },
     async authorisationDocumentPdf({id,actor,authority}) {
       const record=await getRecord(id),uid=assertCurrentAuthoriser(record,actor,authority),declaration=record.authoriserAccessDeclaration;
       if(isLegacyPaymentSheetAuthoriserRoute(record))throw fail("This earlier-sent Payment Sheet is read-only pending owner review.",409,"PAYMENT_SHEET_LEGACY_AUTHORISER_ROUTE_READ_ONLY");
       if(declaration?.accepted!==true||declaration.version!==PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION||String(declaration.actorUid||"")!==uid)throw fail("Complete the Payment Sheet authorisation access-category declaration before opening this document.",428,"PAYMENT_SHEET_ACCESS_DECLARATION_REQUIRED");
       assertTemporaryAccess(record,"AUTHORISER");
       
       const eligible=paymentSheetAuthoriserSentRows(record);
       if(!eligible.length)throw fail("No complete signed payee documents are available for authorisation review.",409,"PAYMENT_SHEET_SIGNED_DOCUMENT_UNAVAILABLE");
       const pdf=await PDFDocument.create({updateMetadata:false}),regular=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
       const ink=rgb(.12,.16,.19),muted=rgb(.35,.39,.42),rule=rgb(.68,.76,.71),green=rgb(.91,.95,.92);
       let page=pdf.addPage([612,792]),y=744;
       const safe=value=>String(value??"—").replace(/[^ -~]/g,"?").slice(0,120);
       const line=(value,{size=8,font=regular,color=ink,step=16}={})=>{if(y<52){page=pdf.addPage([612,792]);y=744;}page.drawText(safe(value),{x:48,y,size,font,color,maxWidth:516});y-=step;};
       page.drawRectangle({x:42,y:690,width:528,height:42,color:green,borderColor:rule,borderWidth:.7});
       page.drawText("IRPA CONFIDENTIAL PAYMENT SHEET",{x:52,y:714,size:13,font:bold,color:ink});
       line("Complete signed payee documents for authenticated authorisation review",{size:9,color:muted,step:22});
       line("Reference: "+(record.reference||record.id),{font:bold});line("Title: "+(record.title||"Payment Sheet"));line("Period: "+(record.period||"—"));
       line("Status: "+(record.status||"—"));line("Requester: "+String(record.requesterIdentity?.name||"Unavailable")+" · "+String(record.requesterIdentity?.title||"Unavailable"));line("Authoriser: "+String(authority.displayName||"Unavailable")+" · "+String(authority.appointmentTitle||authority.authorityRole||"Current authorised office"));line("Signed rows included: "+eligible.length,{font:bold,step:20});
       for(let index=0;index<eligible.length;index++){
         const row=eligible[index];
         if(!row.signedStorageId||!/^[a-f0-9]{64}$/i.test(String(row.signedHash||"")))throw fail("A signed payee document is missing its verified storage reference or SHA-256 hash.",409,"PAYMENT_SHEET_SIGNED_DOCUMENT_UNAVAILABLE");
         const signedBytes=await privateGet(row.signedStorageId);
         if(!(signedBytes instanceof Uint8Array)||signedBytes.length<5||String.fromCharCode(...signedBytes.subarray(0,5))!=="%PDF-"||await sha256Hex(signedBytes)!==String(row.signedHash).toLowerCase())throw fail("A signed payee document failed Gateway SHA-256 verification.",409,"PAYMENT_SHEET_SIGNED_DOCUMENT_HASH_MISMATCH");
         line("PAYEE "+(index+1)+": "+safe(row.signerName||row.email||"Payee")+" · "+safe(row.amount)+" "+safe(row.currency||record.currency||"TZS"),{font:bold,size:9,step:18});
         line("Signature date: "+safe(row.signedAt||"Not recorded")+" · Row status: "+safe(row.status),{size:8,color:muted,step:16});
         try{const doc=await PDFDocument.load(signedBytes,{updateMetadata:false});(await pdf.copyPages(doc,doc.getPageIndices())).forEach(copied=>pdf.addPage(copied));}
         catch{throw fail("A signed payee document is not a readable PDF.",409,"PAYMENT_SHEET_SIGNED_DOCUMENT_INVALID");}
         if(row.requesterPaymentDetailsStorageId){
           if(!/^[a-f0-9]{64}$/i.test(String(row.requesterPaymentDetailsHash||"")))throw fail("A payment-particulars document is missing its verified SHA-256 hash.",409,"PAYMENT_SHEET_PARTICULARS_DOCUMENT_HASH_MISSING");
           const detailsBytes=await privateGet(row.requesterPaymentDetailsStorageId);
           if(!(detailsBytes instanceof Uint8Array)||detailsBytes.length<5||String.fromCharCode(...detailsBytes.subarray(0,5))!=="%PDF-"||await sha256Hex(detailsBytes)!==String(row.requesterPaymentDetailsHash).toLowerCase())throw fail("A payment-particulars document failed Gateway SHA-256 verification.",409,"PAYMENT_SHEET_PARTICULARS_DOCUMENT_HASH_MISMATCH");
           try{const doc=await PDFDocument.load(detailsBytes,{updateMetadata:false});(await pdf.copyPages(doc,doc.getPageIndices())).forEach(copied=>pdf.addPage(copied));}
           catch{throw fail("A payment-particulars document is not a readable PDF.",409,"PAYMENT_SHEET_PARTICULARS_DOCUMENT_INVALID");}
         }
       }
       if(isStructuredPaymentSheet(record))await appendPaymentIdentityReferencePages(pdf,record,{authority,includePendingAuthoriser:eligible.some(row=>row.status==="SIGNED")});
       stripPaymentPdfMetadata(pdf);const bytes=new Uint8Array(await pdf.save({useObjectStreams:false,updateMetadata:false})),hash=await sha256Hex(bytes);
       await appendReadAudit(record,{event:"PAYMENT_SHEET_AUTHORISER_SIGNED_DOCUMENT_READ",actorOffice:authority.authorityRole,actorUid:uid,capacity:authority.capacity,hash,rowCount:eligible.length});
       return {bytes,hash};
     },
     async authoriseRows({id,actor,authority,decisions,signature,signatureProfileUid="",appUrl=""}) {
      const record=await getRecord(id),uid=String(actor?.uid||"");
      if(!uid)throw fail("Authentication is required before authorisation.",401,"AUTH_REQUIRED");
      if(!isStructuredPaymentSheet(record))throw fail("Per-signer authorisation applies only to the current structured Payment Sheet workflow.",409,"PAYMENT_SHEET_STAGE2_RECORD_REQUIRED");
      if(isLegacyPaymentSheetAuthoriserRoute(record))throw fail("This earlier-sent Payment Sheet is read-only pending owner review. No decision has been recorded.",409,"PAYMENT_SHEET_LEGACY_AUTHORISER_ROUTE_READ_ONLY");
      if(record.authoriserLinkDeliveryStatus!=="SENT")throw fail("The requester has not sent this Payment Sheet for authorisation.",403,"PAYMENT_SHEET_AUTHORISER_NOT_SENT");
      const capacity=String(authority?.capacity||"").toUpperCase(),edUid=String(authority?.edUid||""),employeeRegisterUid=String(authority?.employeeRegisterUid||""),delegationId=String(authority?.delegationId||"");
      if(!authority||String(authority.uid||"")!==uid||!edUid)throw fail("The signed-in UID must resolve to a current authority record through the Employee Register and ED delegation resolver.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
      if(capacity==="OFFICE_HOLDER"&&(employeeRegisterUid?employeeRegisterUid!==edUid:edUid!==uid))throw fail("The office-holder Employee Register appointment does not match the resolved authority record.",403,"PAYMENT_SHEET_ED_IDENTITY_MISMATCH");
      if(capacity==="DELEGATE"&&(!delegationId||(employeeRegisterUid?employeeRegisterUid===edUid:edUid===uid)))throw fail("A current ED delegation record is required for an alternate authoriser.",403,"PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
      if(!["OFFICE_HOLDER","DELEGATE"].includes(capacity))throw fail("The resolved authority record has no valid office-holder or delegation capacity.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
      if(uid!==String(record.authoriserUid||"")||record.authoriserStatus!=="ASSIGNED")throw fail("The signed-in UID is not the currently selected authoriser for this Payment Sheet.",403,"PAYMENT_SHEET_NOMINATED_AUTHORISER_MISMATCH");
      if(uid===String(record.requesterUid||"")||uid===String(record.documentOwnerUid||""))throw fail("The requester/document owner cannot authorise their own Payment Sheet.",403,"PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");
      const authoriserName=clean(authority.displayName),authoriserTitle=clean(authority.appointmentTitle||authority.authorityRole);
      if(!authoriserName||!authoriserTitle)throw fail("The current authoriser's verified register name and official title are required before a Payment Sheet decision.",409,"PAYMENT_SHEET_AUTHORISER_IDENTITY_UNAVAILABLE");
      if(!record.requesterIdentity?.signatureStorageId||!clean(record.requesterIdentity.name)||!clean(record.requesterIdentity.title))throw fail("The requester identity and signature reference are incomplete; payment authorisation is blocked.",409,"PAYMENT_SHEET_REQUESTER_IDENTITY_UNAVAILABLE");
      if(String(signatureProfileUid||"")!==uid)throw fail("The signature specimen must be loaded by the Gateway from the authenticated UID’s own active Signature Profile.",403,"PAYMENT_SHEET_SIGNATURE_PROFILE_UID_REQUIRED");
       const accessDeclaration=record.authoriserAccessDeclaration;
       if(accessDeclaration?.accepted!==true||accessDeclaration.version!==PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION||String(accessDeclaration.actorUid||"")!==uid)throw fail("Accept the Payment Sheet authorisation access-category declaration before deciding rows.",403,"PAYMENT_SHEET_ACCESS_DECLARATION_REQUIRED");
      if(!Array.isArray(decisions)||decisions.length!==1)throw fail("Authorise or reject one signed payee row at a time.",422,"PAYMENT_SHEET_ONE_ROW_AT_A_TIME");
      const validatedSignature=await validateSignatureInput(signature);
      if(validatedSignature.type!=="drawn")throw fail("An active saved Signature Profile PNG is required for Payment Sheet authorisation.",422,"PAYMENT_SHEET_AUTHORISER_SIGNATURE_REQUIRED");
      const signaturePayload=validatedSignature.value.slice("data:image/png;base64,".length);
      const signatureBytes=Uint8Array.from(atob(signaturePayload),character=>character.charCodeAt(0));
      const authoriserSignatureHash=await sha256Hex(signatureBytes);
      const seen=new Set(),prepared=[];
      for(const decision of decisions){
        const signerId=clean(decision?.signerId),choice=clean(decision?.decision).toUpperCase(),reason=clean(decision?.reason);
        if(!signerId||seen.has(signerId))throw fail("Each signer row may appear only once in an authorisation submission.",422,"PAYMENT_SHEET_DECISION_DUPLICATE");
        seen.add(signerId);
        if(!["AUTHORISED","REJECTED"].includes(choice))throw fail("Choose AUTHORISED or REJECTED for every selected signer row.",422,"PAYMENT_SHEET_DECISION_INVALID");
        if(choice==="REJECTED"&&(!reason||reason.length>2000))throw fail("A rejection reason of 1 to 2,000 characters is required.",422,"PAYMENT_SHEET_REJECTION_REASON_REQUIRED");
        if(choice==="AUTHORISED"&&reason.length>2000)throw fail("The authorisation note cannot exceed 2,000 characters.",422,"PAYMENT_SHEET_DECISION_REASON_INVALID");
        const row=record.signers.find(item=>String(item.signerId)===signerId);
        if(!row)throw fail("The selected signer row does not belong to this Payment Sheet.",404,"PAYMENT_SHEET_SIGNER_NOT_FOUND");
        if(row.status!=="SIGNED"||row.confirmed!==true||row.flagged===true||!row.signedStorageId||!/^[a-f0-9]{64}$/i.test(String(row.signedHash||"")))throw fail("Only a complete, unflagged signed row with verified document evidence may be authorised or rejected.",409,"PAYMENT_SHEET_ROW_NOT_READY_FOR_AUTHORISATION");
        if(!paymentSheetAuthoriserSentRows(record).some(sentRow=>String(sentRow.signerId)===signerId))throw fail("This signed row has not been selected and sent to the authoriser by the requester.",403,"PAYMENT_SHEET_ROW_NOT_SENT_FOR_AUTHORISATION");
        const signedBytes=await privateGet(row.signedStorageId);
        if(!(signedBytes instanceof Uint8Array)||signedBytes.length<5||String.fromCharCode(...signedBytes.subarray(0,5))!=="%PDF-"||await sha256Hex(signedBytes)!==String(row.signedHash).toLowerCase())throw fail("The signer PDF failed Gateway SHA-256 verification; no decision was recorded.",409,"PAYMENT_SHEET_SIGNED_DOCUMENT_HASH_MISMATCH");
        prepared.push({row,choice,reason,signedBytes});
      }
      const at=now().toISOString(),decisionEvents=[];
      const authoriserSignatureStorageId=await privatePut("payment-sheets/"+id+"/authoriser/signature-"+randomHex(12)+".png",signatureBytes,"image/png",null);
      for(const item of prepared){
        const {row,choice,reason,signedBytes}=item;
        if(choice==="AUTHORISED"){
          const destinationOffice=clean(record.designatedFinanceOffice);
          if(!destinationOffice)throw fail("The Payment Sheet must identify its registered Finance destination before authorisation.",409,"PAYMENT_FINANCE_DESTINATION_MISSING");
          const archiveHash=await sha256Hex(signedBytes);
          if(archiveHash!==String(row.signedHash).toLowerCase())throw fail("The signed payee document changed before Finance archiving.",409,"PAYMENT_FINANCE_ARCHIVE_INTEGRITY_FAILED");
          const archiveStorageId=await privatePut("payment-sheets/"+id+"/archive/"+row.signerId+"/authorised-signed.pdf",new Uint8Array(signedBytes),"application/pdf",null);
          const handoffStatus=row.paymentMethod==="mobile_money"&&row.mobileNumberVerified!==true?"AWAITING_MOBILE_VERIFICATION":"READY_FOR_PAYMENT";
          row.paymentArchive={status:"ARCHIVED",storageId:archiveStorageId,sourceStorageId:String(row.signedStorageId),hash:archiveHash,sourceHash:archiveHash,archivedAt:at,routedAt:at,classification:"L2",destinationOffice,destinationQueue:"AUTHORISED_PAYMENT_SHEETS",handoffStatus,...(handoffStatus==="READY_FOR_PAYMENT"?{readyAt:at}:{})};
        }
        const evidence={
          decision:choice,
          actorUid:uid,
          authorityRole:String(authority.authorityRole),
          authoriserName,
          authoriserTitle,
          capacity:String(authority.capacity||""),
          edUid:String(authority.edUid),
          delegationId:authority.delegationId||null,
          authoriserSignatureStorageId,
          authoriserSignatureHash,
          signatureProfileUid:uid,
          authoriserSignatureType:"SAVED_PROFILE",
          signedHash:String(row.signedHash||"").toLowerCase(),
          archiveHash:choice==="AUTHORISED"?String(row.paymentArchive?.hash||"").toLowerCase():null,
          decidedAt:at,
          reason:choice==="REJECTED"?reason:(reason||null)
        };
        row.status=choice;
        row.authorisation={...evidence};
        row.decisionByUid=uid;
        row.decisionAt=at;
        row.authorisedByUid=choice==="AUTHORISED"?uid:null;
        row.authorisedAt=choice==="AUTHORISED"?at:null;
        row.authoriserAuthorityRole=evidence.authorityRole;
        row.authoriserDelegationId=evidence.delegationId;
        row.rejectionReason=choice==="REJECTED"?reason:null;
        decisionEvents.push({
          event:choice==="AUTHORISED"?"PAYMENT_SIGNER_AUTHORISED":"PAYMENT_SIGNER_REJECTED",
          actorUid:uid,
          signerId:row.signerId,
          authorityRole:evidence.authorityRole,
          capacity:evidence.capacity,
          edUid:evidence.edUid,
          delegationId:evidence.delegationId,
          authoriserSignatureHash,
          authoriserName,
          authoriserTitle,
          signatureProfileUid:uid,
          at,
          reason:evidence.reason,
          signedHash:row.signedHash,
          paymentArchive:row.paymentArchive||null
        });
      }
      updateStructuredPaymentSheetStatus(record);
      const allDecided=record.signers.every(row=>["AUTHORISED","REJECTED"].includes(String(row.status)));
      // Historical cutoff metadata is not an access control; new decisions never create it.
      delete record.authoriserAccessExpiresAt;
      const previousCompiledStorageId=record.compiledSheetStorageId||null;
      const compiled=await buildCompiledSheet(record,{baseStorageId:record.originalStorageId});
      record.compiledSheetStorageId=compiled.storageId;
      record.compiledSheetHash=compiled.hash;
      record.compiledSheetUpdatedAt=at;
      record.compiledAuthorisedSignerIds=record.signers.filter(row=>row.status==="AUTHORISED").map(row=>String(row.signerId));
      record.compiledAuthorisedAt=at;
      for(const item of prepared)if(item.choice==="AUTHORISED"){
        await appendAudit(record,{event:"PAYMENT_SIGNER_ARCHIVED",actorUid:uid,signerId:item.row.signerId,at,paymentArchive:item.row.paymentArchive});
        await appendAudit(record,{event:"PAYMENT_SHEET_FINANCE_ARCHIVE_ROUTED",actorUid:uid,signerId:item.row.signerId,at,destinationOffice:item.row.paymentArchive.destinationOffice,destinationQueue:item.row.paymentArchive.destinationQueue,handoffStatus:item.row.paymentArchive.handoffStatus,signedHash:item.row.paymentArchive.sourceHash,archiveHash:item.row.paymentArchive.hash});
      }
      for(const event of decisionEvents)await appendAudit(record,event);
      await saveRecord(record);
      if(previousCompiledStorageId&&previousCompiledStorageId!==compiled.storageId){try{await storage.delete?.(previousCompiledStorageId);}catch{/* keep the committed decision when best-effort stale compilation cleanup fails */}}
      let requesterNotificationStatus="NOT_CONFIGURED";
      if(typeof notifyRequester==="function"&&record.requesterEmail){
        const link=buildRequesterRegisterLink(appUrl,id);
        try{
          const sent=await notifyRequester({email:record.requesterEmail,link,kind:"requester-authorisation-notice"});
          if(sent?.accepted!==true)throw new Error("Requester authorisation notice was not accepted by SMTP.");
          requesterNotificationStatus="SENT";
          await appendAudit(record,{event:"PAYMENT_REQUESTER_AUTHORISATION_NOTIFIED",actorUid:uid,at:now().toISOString(),rows:prepared.map(({row})=>row.signerId)});
        }catch(error){
          requesterNotificationStatus="FAILED";
          await appendAudit(record,{event:"PAYMENT_REQUESTER_AUTHORISATION_NOTIFICATION_FAILED",actorUid:uid,at:now().toISOString(),code:String(error?.code||"MAIL_DELIVERY_FAILED")});
        }
        await saveRecord(record);
      }
      return {
        ok:true,
        id:record.id,
        status:record.status,
        allDecided,
        requesterNotificationStatus,
        rows:prepared.map(({row})=>({signerId:row.signerId,status:row.status,authorisedAt:row.authorisedAt,rejectionReason:row.rejectionReason,financeHandoffStatus:row.paymentArchive?.handoffStatus||null,financeDestinationOffice:row.paymentArchive?.destinationOffice||null}))
      };
    },
    async requesterTasks({actor}) {
      const uid=String(actor?.uid||"");
      if(!uid)throw fail("Authenticated requester identity is required.",401,"AUTH_REQUIRED");
      const records=await meta.list("paymentSheets","requesterUid",uid,5000);
      const signedStatuses=new Set(["SIGNED","AUTHORISED","REJECTED","PAID"]);
      return (Array.isArray(records)?records:[])
        .filter(record=>record?.documentType==="PAYMENT_SHEET"&&String(record.requesterUid||"")===uid)
        .map(record=>{
          const rows=(record.signers||[]).filter(row=>signedStatuses.has(String(row.status))&&row.confirmed===true&&row.flagged!==true);
          if(!rows.length)return null;
          return {
            id:String(record.id||""),
            title:String(record.title||"Payment Sheet"),
            period:String(record.period||""),
            status:String(record.status||""),
            requesterAccessExpiresAt:null,
            authoriserEmail:String(record.authoriserEmail||""),
            authoriserStatus:String(record.authoriserStatus||"NOT_ASSIGNED"),
            authoriserLinkDeliveryStatus:String(record.authoriserLinkDeliveryStatus||"NOT_SENT"),
            pendingAuthorisationRows:rows.filter(row=>row.status==="SIGNED").length,
            requesterNoticeFailedCount:rows.filter(row=>String(row.requesterNotice?.status||"")==="FAILED").length,
            rows:rows.map(row=>({
              signerId:String(row.signerId),
              signerName:String(row.signerName||"Payee"),
              status:String(row.status),
              signedAt:row.signedAt||null,
              requesterNoticeStatus:String(row.requesterNotice?.status||"NOT_RECORDED"),
              requesterNoticeAttempts:Number(row.requesterNotice?.attempts||0),
              requesterNoticeLastAttemptAt:row.requesterNotice?.lastAttemptAt||null,
              canRetryRequesterNotice:["SIGNED","AUTHORISED","REJECTED","PAID"].includes(String(row.status))&&Boolean(row.signedStorageId)&&String(row.requesterNotice?.status||"")!=="SENT"
            }))
          };
        })
        .filter(Boolean)
        .sort((a,b)=>String(b.rows.map(row=>row.signedAt||"").sort().at(-1)||"").localeCompare(String(a.rows.map(row=>row.signedAt||"").sort().at(-1)||"")));
    },
    async requesterOverview({id,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid))throw fail("Only the authenticated payer may manage payment rows.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      const requesterAccessExpiresAt=null;
      await appendReadAudit(record,{event:"PAYMENT_FULL_SHEET_REQUESTER_READ",actorOffice:"Document Owner",actorUid:actor?.uid,capacity:"REQUESTER"});
      const rows=[];
      for(const row of record.signers){
        const particulars=row.particularsCiphertext?await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}):{};
        rows.push({signerId:row.signerId,signerName:row.signerName,status:row.status,signedAt:row.signedAt||null,authorisation:row.authorisation?{...row.authorisation}:null,authoriserNoticeStatus:row.authoriserNotice?.status||"NOT_RECORDED",authoriserNoticeAttempts:Number(row.authoriserNotice?.attempts||0),authoriserNoticeLastAttemptAt:row.authoriserNotice?.lastAttemptAt||null,authoriserNoticeLastErrorCode:row.authoriserNotice?.lastErrorCode||null,requesterNoticeStatus:row.requesterNotice?.status||"NOT_RECORDED",requesterNoticeAttempts:Number(row.requesterNotice?.attempts||0),requesterNoticeLastAttemptAt:row.requesterNotice?.lastAttemptAt||null,requesterNoticeLastErrorCode:row.requesterNotice?.lastErrorCode||null,rejectionReason:row.rejectionReason||null,requesterSignedDocumentAvailable:Boolean(row.signedStorageId&&["SIGNED","PAID","AUTHORISED","REJECTED"].includes(row.status)),requesterPaymentDetailsAvailable:Boolean(row.requesterPaymentDetailsStorageId&&["SIGNED","PAID","AUTHORISED","REJECTED"].includes(row.status)&&row.confirmed===true&&!row.flagged),amount:row.amount,currency:row.currency,paymentMethod:row.paymentMethod,particularsMode:row.particularsMode,particulars,mobileNumberVerified:row.mobileNumberVerified===true,mobileVerifiedAt:row.mobileVerifiedAt||null,paidAt:row.paidAt||null,paidByUid:row.paidByUid||null,flagged:row.flagged===true,confirmed:row.confirmed===true,canSendForAuthorisation:row.status==="SIGNED"&&row.confirmed===true&&row.flagged!==true&&Boolean(row.signedStorageId)&&/^[a-f0-9]{64}$/i.test(String(row.signedHash||""))&&row.authoriserNotice?.status!=="SENT"});
      }
      const hasDecision=(record.signers||[]).some(row=>["AUTHORISED","REJECTED"].includes(String(row.status)));
       return {ok:true,id:record.id,title:record.title,period:record.period,status:record.status,termsAcceptedAt:record.termsAcceptedAt||null,requesterCheckDeclaration:record.requesterCheckDeclaration?{checkedBy:record.requesterCheckDeclaration.checkedBy||"",acceptedAt:record.requesterCheckDeclaration.acceptedAt||null,actorUid:record.requesterCheckDeclaration.actorUid||null,signerIds:Array.isArray(record.requesterCheckDeclaration.signerIds)?record.requesterCheckDeclaration.signerIds:[]}:null,requesterAccessExpiresAt,authoriserEmail:record.authoriserEmail||"",authoriserStatus:record.authoriserStatus||"NOT_ASSIGNED",authoriserLinkDeliveryStatus:record.authoriserLinkDeliveryStatus||"NOT_SENT",authoriserRoutingVersion:record.authoriserRoutingVersion||null,authoriserSubmittedSignerIds:Array.isArray(record.authoriserSubmittedSignerIds)?record.authoriserSubmittedSignerIds:[],authoriserLegacyReadOnly:isLegacyPaymentSheetAuthoriserRoute(record)&&record.authoriserLinkDeliveryStatus==="SENT",canReassignAuthoriser:!record.authoriserUid&&!hasDecision,canRevokeAuthoriser:Boolean(record.authoriserUid&&!hasDecision),rows};
    },
    async resendRequesterNotice({id,signerId,actor,sendOwnerNotice,appUrl}) {
      const record=await getRecord(id),uid=String(actor?.uid||"");
      if(!uid||uid!==String(record.requesterUid||"")||uid!==String(record.documentOwnerUid||""))throw fail("Only the authenticated requester may resend the Payment Sheet return notification.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      assertTemporaryAccess(record,"REQUESTER");
      const row=(record.signers||[]).find(item=>String(item.signerId)===String(signerId));
      if(!row||!["SIGNED","AUTHORISED","REJECTED","PAID"].includes(String(row.status))||row.confirmed!==true||row.flagged===true||!row.signedStorageId)throw fail("Only a confirmed signed payee row may be returned to the requester.",409,"PAYMENT_SHEET_SIGNED_ROWS_REQUIRED");
      const signedBytes=await privateGet(row.signedStorageId);
      if(await sha256Hex(signedBytes)!==String(row.signedHash||""))throw fail("The signed payee PDF failed its integrity check; no return notification was sent.",409,"PAYMENT_REQUESTER_SIGNED_DOCUMENT_HASH_MISMATCH");
      const recipient=clean(record.requesterEmail||record.ownerCollectionEmail).toLowerCase();
      if(!recipient||typeof sendOwnerNotice!=="function")throw fail("Requester email delivery is not configured for this Payment Sheet.",503,"PAYMENT_REQUESTER_NOTIFICATION_UNAVAILABLE");
      const at=now().toISOString(),attempts=Number(row.requesterNotice?.attempts||0)+1,link=buildRequesterRegisterLink(appUrl,id);
      try{
        const sent=await sendOwnerNotice({email:recipient,link,kind:"requester-notice"});
        if(sent?.accepted!==true)throw new Error("Requester notification was not accepted by SMTP.");
        row.requesterNotice={status:"SENT",attempts,lastAttemptAt:at,sentAt:at,lastErrorCode:null};
        await appendAudit(record,{event:"PAYMENT_REQUESTER_NOTIFICATION_RESENT",actorIdentityType:"AUTHENTICATED_REQUESTER",actorUid:uid,signerId:row.signerId,at,attempts});
        await saveRecord(record);
        return {ok:true,id:record.id,signerId:row.signerId,status:"SENT",attempts,sentAt:at};
      }catch(error){
        row.requesterNotice={status:"FAILED",attempts,lastAttemptAt:at,sentAt:null,lastErrorCode:String(error?.code||"MAIL_DELIVERY_FAILED")};
        await appendAudit(record,{event:"PAYMENT_REQUESTER_NOTIFICATION_RESEND_FAILED",actorIdentityType:"AUTHENTICATED_REQUESTER",actorUid:uid,signerId:row.signerId,at,attempts,code:String(error?.code||"MAIL_DELIVERY_FAILED")});
        await saveRecord(record);
        throw fail("The signed row remains saved. The requester return email could not be resent; use the persistent requester register to reopen it.",503,"PAYMENT_REQUESTER_NOTIFICATION_RESEND_FAILED");
      }
    },
    async setRequesterPaymentMethod({id,signerId,paymentMethod,actor}) {
      const record=await getRecord(id);
      if(String(actor?.uid||"")!==String(record.requesterUid||""))throw fail("Only the authenticated requester/payer may set a payee payment method.",403,"PAYMENT_SHEET_OWNER_REQUIRED");
      if(!record.ownerCollectionEmail||!(record.paymentSheetDeclaration?.accepted===true&&record.paymentSheetDeclaration?.version===STRUCTURED_PAYMENT_SHEET_DECLARATION_VERSION||record.confidentialityDeclaration?.accepted===true))throw fail("This payment-sheet record does not support structured requester method assignment.",403,"PAYMENT_SHEET_METHOD_ASSIGNMENT_UNAVAILABLE");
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
      const hasSignedPending=(record.signers||[]).some(row=>row.status==="SIGNED"&&row.confirmed===true&&row.flagged!==true);
      return {ok:true,id,title:record.title,period:record.period,status:record.status,sessionToken,sessionExpiresAt:record.ownerCollectionSessionExpiresAt,sourceHash:record.originalHash,compiledSheetHash:record.compiledSheetHash||record.originalHash,compiledUpdatedAt:record.compiledSheetUpdatedAt||null,authoriserEmail:record.authoriserEmail||"",authoriserStatus:record.authoriserStatus||"NO_AUTHORISER",canReassignAuthoriser:!record.authoriserUid&&hasSignedPending&&!(record.signers||[]).some(row=>["AUTHORISED","REJECTED"].includes(String(row.status))),rows:record.signers.map(row=>({signerId:row.signerId,signerName:row.signerName,status:row.status,authoriserNoticeStatus:row.authoriserNotice?.status||"NOT_RECORDED",authoriserNoticeAttempts:Number(row.authoriserNotice?.attempts||0),authoriserNoticeLastAttemptAt:row.authoriserNotice?.lastAttemptAt||null,authoriserNoticeLastErrorCode:row.authoriserNotice?.lastErrorCode||null,invitationStatus:row.invitationStatus||"NOT_SENT",canManageInvitation:!["SIGNED","PAID","AUTHORISED","REJECTED"].includes(String(row.status)),signedAt:row.signedAt||null,paidAt:row.paidAt||null,rejectionReason:row.rejectionReason||null,authorisation:row.authorisation?{...row.authorisation}:null}))};
    },
    async createStructured({input,requester,requesterIdentity,requesterSignature,authoriserResolution=null}) {
      if(!requester?.uid||String(requester.uid)!==String(input?.requesterUid))throw fail("Requester identity mismatch.",403);

      if(input?.documentType!=="PAYMENT_SHEET")throw fail("Payment-sheet workflow must be explicitly selected.",422,"PAYMENT_SHEET_TYPE_REQUIRED");
      const declaration=input?.paymentSheetDeclaration,requiredDeclarationText="I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.";
      if(declaration?.accepted!==true||declaration.version!==STRUCTURED_PAYMENT_SHEET_DECLARATION_VERSION||declaration.text!==requiredDeclarationText||String(declaration.actorUid||"")!==String(requester.uid)||!Number.isFinite(Date.parse(String(declaration.acceptedAt||""))))throw fail("The authenticated requester must accept the Payment Sheet declaration before creation.",422,"PAYMENT_SHEET_DECLARATION_REQUIRED");
      const declarationRecord={accepted:true,version:declaration.version,text:requiredDeclarationText,acceptedAt:now().toISOString(),actorUid:String(requester.uid)};
      const title=clean(input.title),period=clean(input.period),ownerEmail=clean(input.ownerCollectionEmail).toLowerCase(),ownerEmailConfirmation=clean(input.ownerCollectionEmailConfirmation).toLowerCase();
      if(!["TRIAL","ACTUAL"].includes(String(input.dataMode||"")))throw fail("Select TRIAL or ACTUAL data mode explicitly.",422,"PAYMENT_SHEET_DATA_MODE_REQUIRED");
      const actualOpen=await actualDataGateOpen();
      if(input.dataMode==="ACTUAL"&&(input.actualDataConfirmed!==true||!actualOpen))throw fail("ACTUAL payment-sheet creation is blocked because the explicit confirmation or Gateway ACTUAL-data gate is not satisfied.",403,"PAYMENT_SHEET_ACTUAL_DATA_GATE_CLOSED");
      if(requesterIdentity?.testAccount===true&&input.dataMode!=="TRIAL")throw fail("A TEST requester account may create only TRIAL Payment Sheets.",403,"PAYMENT_SHEET_TEST_ACCOUNT_ACTUAL_DATA_FORBIDDEN");
      if(!title||title.length>180||!period||period.length>120)throw fail("A title and payment period are required.",422,"PAYMENT_SHEET_HEADER_REQUIRED");
      if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(ownerEmail)||ownerEmail.length>254)throw fail("A valid owner collection email is required.",422,"PAYMENT_SHEET_OWNER_EMAIL_REQUIRED");
      if(ownerEmailConfirmation!==ownerEmail)throw fail("Confirm the owner collection email before creating and sending the payment sheet.",422,"PAYMENT_SHEET_OWNER_EMAIL_CONFIRMATION_REQUIRED");
       const authoriserEmail="";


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
        return {signerId:"row-"+randomHex(12),email,signerName:email,dailyAmount,dailyAmountMinorUnits,days,amount,amountMinorUnits:String(amountMinorUnits),currency,paymentMethod,particularsMode:"signer",status:"PENDING",invitationStatus:"NOT_SENT",confirmed:false,flagged:false,particularsCiphertext:null,particularsVersion:0,signaturePlacementVersion:STRUCTURED_PAYMENT_SHEET_PLACEMENT_VERSION,...getStructuredPayeePlacement(index)};
      });
      const totalAmountMinorUnits=signers.reduce((sum,row)=>sum+BigInt(row.amountMinorUnits),0n);
      if(totalAmountMinorUnits>1000000000000000n)throw fail("Calculated payment-sheet total is outside the allowed range.",422,"PAYMENT_SHEET_AMOUNT_INVALID");
      const totalAmount=Number(totalAmountMinorUnits)/100;
      const requesterName=clean(requesterIdentity?.name),requesterTitle=clean(requesterIdentity?.title),requesterEmail=clean(requesterIdentity?.email).toLowerCase();
      if(String(requesterIdentity?.uid||"")!==String(requester.uid)||requesterEmail!==clean(requester.email).toLowerCase()||!requesterName||!requesterTitle)throw fail("A verified Employee/Member Register name, official title, UID and email are required for the requester audit reference.",409,"PAYMENT_SHEET_REQUESTER_IDENTITY_UNAVAILABLE");
      if(String(requesterSignature?.profileUid||"")!==String(requester.uid)||!/^data:image[/]png;base64,[A-Za-z0-9+/]+={0,2}$/.test(String(requesterSignature?.value||""))||!/^[a-f0-9]{64}$/i.test(String(requesterSignature?.sha256||"")))throw fail("The requester's active Signature Profile specimen is required for the payment audit reference.",403,"PAYMENT_SHEET_REQUESTER_SIGNATURE_PROFILE_INVALID");
      const requesterSignatureBytes=Uint8Array.from(atob(String(requesterSignature.value).slice("data:image/png;base64,".length)),character=>character.charCodeAt(0));
      const requesterSignatureHash=await sha256Hex(requesterSignatureBytes);
      if(requesterSignatureHash!==String(requesterSignature.sha256).toLowerCase())throw fail("The requester Signature Profile PNG failed SHA-256 verification.",403,"PAYMENT_SHEET_REQUESTER_SIGNATURE_PROFILE_HASH_MISMATCH");
      const pdf=await PDFDocument.create({updateMetadata:false}),page=pdf.addPage([612,792]),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
      const ink=rgb(.12,.16,.19),muted=rgb(.35,.39,.42),rule=rgb(.68,.76,.71),green=rgb(.91,.95,.92),white=rgb(1,1,1);
      const drawHeader=(target,targetFont,targetBold)=>{
        target.drawText("IMPROVEMENT OF RANGELAND IN PASTORAL AREAS (IRPA)",{x:42,y:760,size:10,font:targetBold,color:ink});
        target.drawText("Pastoral Prosperity",{x:42,y:744,size:8,font:targetFont,color:muted});
        target.drawText(title,{x:42,y:712,size:17,font:targetBold,color:ink});
        target.drawLine({start:{x:42,y:700},end:{x:570,y:700},color:rule,thickness:1});
        target.drawRectangle({x:42,y:674,width:528,height:18,color:green,borderColor:rule,borderWidth:.5});
        target.drawText("DOCUMENT CONTROL",{x:49,y:680,size:8,font:targetBold,color:ink});
        target.drawText("Period: "+period,{x:42,y:656,size:9,font:targetBold,color:ink});
        target.drawText("Currency: TZS",{x:300,y:656,size:9,font:targetFont,color:ink});
        target.drawText("Payment method is selected by the requester for each payee.",{x:42,y:638,size:8,font:targetFont,color:muted});
        target.drawRectangle({x:42,y:600,width:528,height:22,color:green,borderColor:rule,borderWidth:.5});
        const headers=[["S/N",48],["Payee / signer",80],["Daily amount",300],["Days",390],["Total (TZS)",445]];
        headers.forEach(([label,x])=>target.drawText(label,{x,y:608,size:8,font:targetBold,color:ink}));
        target.drawText("Each invitation is prepared individually for one payee.",{x:42,y:580,size:8,font:targetFont,color:muted});
        target.drawLine({start:{x:42,y:38},end:{x:570,y:38},color:rule,thickness:.5});
        target.drawText("IRPA · PAYMENT SHEET · Supporting document only",{x:42,y:25,size:7,font:targetFont,color:muted});
      };
      drawHeader(page,font,bold);
      for(let index=0;index<signers.length;index++){
        const row=signers[index],y=556-index*46;
        page.drawRectangle({x:42,y:y-5,width:528,height:42,color:white,borderColor:rule,borderWidth:.35});
        page.drawText(String(index+1),{x:48,y,size:9,font,color:ink});
        page.drawText(row.email.slice(0,42),{x:80,y,size:9,font,color:ink});
        page.drawText(row.dailyAmount.toFixed(2),{x:300,y,size:9,font,color:ink});
        page.drawText(String(row.days),{x:390,y,size:9,font,color:ink});
        page.drawText(row.amount.toFixed(2),{x:445,y,size:9,font,color:ink});
        page.drawText("Method: "+(row.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer"),{x:80,y:y-16,size:8,font,color:muted});
        page.drawText("Name: ____________________    Signature: ____________________    Date: ____________________",{x:80,y:y-30,size:8,font,color:muted});
      }
      const original=new Uint8Array(await pdf.save({useObjectStreams:false,addDefaultPage:false,updateMetadata:false}));
      const originalHash=await sha256Hex(original),id="PAY-"+crypto.randomUUID(),stored=[];
      try{
        const requesterAssets=await Promise.allSettled([
          privatePut("payment-sheets/"+id+"/requester/requester-signature.png",requesterSignatureBytes,"image/png",null),
          privatePut("payment-sheets/"+id+"/requester-original.pdf",original,"application/pdf",null)
        ]);
        for(const result of requesterAssets)if(result.status==="fulfilled")stored.push(result.value);
        const requesterAssetFailure=requesterAssets.find(result=>result.status==="rejected");
        if(requesterAssetFailure)throw requesterAssetFailure.reason;
        const requesterSignatureStorageId=requesterAssets[0].value,originalStorageId=requesterAssets[1].value;
        const signerCopyResults=await Promise.allSettled(signers.map(async(row,index)=>{
          const copyPdf=await PDFDocument.create({updateMetadata:false}),copyPage=copyPdf.addPage([612,792]),copyFont=await copyPdf.embedFont(StandardFonts.Helvetica),copyBold=await copyPdf.embedFont(StandardFonts.HelveticaBold);
          drawHeader(copyPage,copyFont,copyBold);
          const y=556;
          copyPage.drawText(String(index+1),{x:42,y,size:9,font:copyFont});
          copyPage.drawText(row.email.slice(0,42),{x:75,y,size:9,font:copyFont});
          copyPage.drawText(row.dailyAmount.toFixed(2),{x:300,y,size:9,font:copyFont});
          copyPage.drawText(String(row.days),{x:390,y,size:9,font:copyFont});
          copyPage.drawText(row.amount.toFixed(2),{x:445,y,size:9,font:copyFont});
          copyPage.drawText("Method: "+(row.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer"),{x:75,y:y-16,size:8,font:copyFont});
          copyPage.drawText("Name: ____________________    Signature: ____________________    Date: __________",{x:75,y:y-32,size:8,font:copyFont});
          const bytes=new Uint8Array(await copyPdf.save({useObjectStreams:false,addDefaultPage:false,updateMetadata:false}));
          const copyHash=await sha256Hex(bytes),storageId=await privatePut("payment-sheets/"+id+"/signers/"+row.signerId+"/private.pdf",bytes,"application/pdf",null);
          stored.push(storageId);
          return {signerId:row.signerId,storageId,copyHash,originalHash,pageCount:1};
        }));
        const signerCopyFailure=signerCopyResults.find(result=>result.status==="rejected");
        if(signerCopyFailure)throw signerCopyFailure.reason;
        const signerCopies=signerCopyResults.map(result=>result.value);


        const record={id,documentType:"PAYMENT_SHEET",...resolvePaymentSheetRecordProvenance({input:{...input,documentType:"PAYMENT_SHEET"},id,actualDataGateOpen:actualOpen}),paymentSheetDeclaration:declarationRecord,title,period,ownerCollectionEmail:ownerEmail,authoriserEmail:"",authoriserStatus:"NOT_ASSIGNED",authoriserRoutingVersion:PAYMENT_SHEET_AUTHORISER_ROUTING_VERSION,authoriserSubmittedSignerIds:[],authoriserUid:null,authoriserAuthorityRole:null,authoriserEdUid:null,authoriserDelegationId:null,authoriserResolutionReasonCode:null,authoriserBlockedEmails:[],authoriserLinkDeliveryStatus:"NOT_SENT",requesterUid:String(requester.uid),documentOwnerUid:String(requester.uid),requesterEmail:clean(requester.email).toLowerCase(),requesterRole:String(requester.paymentSheetRequesterRole||""),requesterRegisterCollection:String(requester.paymentSheetRequesterSource||""),requesterIdentity:{uid:String(requester.uid),email:requesterEmail,name:requesterName,title:requesterTitle,sourceCollection:String(requesterIdentity.sourceCollection||requester.paymentSheetRequesterSource||""),testAccount:requesterIdentity.testAccount===true,testOwnerUid:requesterIdentity.testAccount===true?String(requesterIdentity.testOwnerUid||""):"",signatureProfileUid:String(requesterSignature.profileUid),signatureStorageId:requesterSignatureStorageId,signatureHash:requesterSignatureHash,signatureType:"SAVED_PROFILE",recordedAt:now().toISOString()},designatedFinanceOffice:"Finance",paymentMethod:"requester_selected_per_payee",currency,totalAmount,totalAmountMinorUnits:String(totalAmountMinorUnits),originalHash,originalStorageId,sharedRegions:[],totalsRevealed:false,signingMode:"PARALLEL",status:"PREPARED",termsVersion:null,termsAcceptedAt:null,termsAcceptedByUid:null,createdAt:now().toISOString(),signers,signerCopies,audit:[{event:"PAYMENT_SHEET_DECLARATION_ACCEPTED",actorUid:String(requester.uid),at:declarationRecord.acceptedAt,version:declarationRecord.version},{event:"PAYMENT_SHEET_CREATED_FROM_STRUCTURED_ENTRIES",actorUid:String(requester.uid),requesterName,requesterTitle,requesterSignatureProfileUid:String(requesterSignature.profileUid),requesterSignatureHash,at:now().toISOString(),originalHash,signerCount:signers.length}]};
        await meta.create("paymentSheets",id,record);
        return {ok:true,id,status:record.status,totalAmount,totalAmountMinorUnits:String(totalAmountMinorUnits),paymentMethod:"requester_selected_per_payee",currency,originalHash,authoriserEmail:"",authoriserStatus:record.authoriserStatus,authoriserUid:null,authoriserAuthorityRole:null,authoriserReasonCode:null,signers:signers.map(row=>({signerId:row.signerId,email:row.email,dailyAmount:row.dailyAmount,dailyAmountMinorUnits:row.dailyAmountMinorUnits,days:row.days,total:row.amount,amountMinorUnits:row.amountMinorUnits,currency:row.currency,paymentMethod:row.paymentMethod,copyHash:signerCopies.find(copy=>copy.signerId===row.signerId).copyHash}))};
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
      if(!row||row.invitationStatus!=="SENT"||["SIGNED","PAID","AUTHORISED","REJECTED"].includes(String(row.status)))throw fail("This signer copy is not available to this account after signing.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      if(user?.emailVerified!==true||clean(user?.email).toLowerCase()!==String(row.email||"").toLowerCase())throw fail("This signer copy is not available to this account.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      if(row.uid&&String(row.uid)!==String(user?.uid||""))throw fail("This signer copy is not available to this account.",403,"PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
      if(!row.uid){row.uid=String(user.uid);record.audit.push({event:"PAYMENT_SHEET_SIGNER_IDENTITY_BOUND",actorUid:String(user.uid),signerId:row.signerId,at:now().toISOString()});await saveRecord(record);}
      const asset=record.signerCopies.find(item=>item.signerId===row.signerId);
      if(!asset||asset.originalHash!==record.originalHash)throw fail("Signer-copy source hash binding failed.",409,"PAYMENT_SHEET_HASH_BINDING_FAILED");
      const bytes=await privateGet(asset.storageId);
      if(await sha256Hex(bytes)!==asset.copyHash)throw fail("Signer-copy integrity check failed.",409,"PAYMENT_SHEET_COPY_HASH_MISMATCH");
      return {bytes,hash:asset.copyHash};
    },
    async saveParticulars({id,signerId,sessionToken,particulars,sendSignerNotice,appUrl}) {
      const record=await getRecord(id),index=record.signers.findIndex(row=>row.signerId===String(signerId));
      if(index<0)throw fail("Signer row not found.",404);
      const row=record.signers[index],sessionParts=String(sessionToken||"").split(".");
      const sessionValid=sessionParts.length===3&&sessionParts[0]===id&&sessionParts[1]===String(signerId)&&await sha256Hex(new TextEncoder().encode(sessionParts[2]))===String(row.sessionTokenHash||"");
      if(!sessionValid||row.sessionTokenStatus!=="active")throw fail("An active item-scoped signer session is required to submit payment particulars.",403,"PAYMENT_SHEET_SIGN_SESSION_FORBIDDEN");
      const actor={uid:"PAYEE:"+String(row.signerId),email:String(row.email||"")};
      if(row.particularsMode!=="signer")throw fail("Signer-provided receiving details are required.",409,"PAYMENT_PARTICULARS_ENTRY_FORBIDDEN");
      if(!particulars||typeof particulars!=="object"||Array.isArray(particulars))throw fail("Payment particulars are required.");
      if(["PAID","AUTHORISED","REJECTED"].includes(String(row.status)))throw fail("Authorised or rejected payment particulars are locked; a decided row cannot be reopened.",409,"PAYMENT_PARTICULARS_LOCKED");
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
        const issued=await issueEmailSigningLink({envelopeId:id,signerId:row.signerId,email:row.email,now:now()});
        delete next.paymentInvitationExpiresAt;
        const oldHash=String(row.tokenHash||"");
        next.emailLinkTokenHistory=[...(row.emailLinkTokenHistory||[]),...(oldHash?[{tokenHash:oldHash,status:"replaced",replacedAt:now().toISOString()}]:[])].slice(-20);
        next.tokenHash=issued.record.tokenHash;next.emailHash=issued.record.emailHash;next.invitationStatus="QUEUED";
        const base=String(appUrl||"").replace(/\/$/,"");
        if(/^https:\/\//i.test(base))reissueLink=base+"/?emailSignToken="+encodeURIComponent("irpa-payment-signer."+id+"."+row.signerId+"."+issued.token);
        record.status="IN_PROGRESS";
      }
      record.signers[index]=next;
      if(isStructuredPaymentSheet(record))updateStructuredPaymentSheetStatus(record);
      await appendAudit(record,{event:"PAYMENT_PARTICULARS_ENCRYPTED",actorUid:actor.uid,signerId:row.signerId,at:now().toISOString(),version:updated.particularsVersion,requiresResigning:afterSignature});
      await saveRecord(record);
      let notificationStatus="NOT_REQUIRED";
      if(afterSignature){
        try{
          if(!reissueLink||typeof sendSignerNotice!=="function")throw new Error("A secure signer re-invitation is unavailable.");
          const sent=await sendSignerNotice({email:row.email,link:reissueLink,kind:"signer"});
          if(sent?.accepted!==true)throw new Error("The re-signing invitation was not accepted by SMTP.");
          notificationStatus="SENT";record.signers[index].invitationStatus="SENT";record.signers[index].status="SENT";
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
      const verificationEvent={event:"MOBILE_NUMBER_MANUALLY_VERIFIED",actorUid:actor.uid,signerId:row.signerId,at:row.mobileVerifiedAt};
      await appendAudit(record,verificationEvent);
      let financeHandoffStatus=row.paymentArchive?.handoffStatus||null;
      if(row.status==="AUTHORISED"&&row.paymentArchive?.status==="ARCHIVED"&&row.paymentArchive?.destinationQueue==="AUTHORISED_PAYMENT_SHEETS"){
        record.signers[index].paymentArchive={...row.paymentArchive,handoffStatus:"READY_FOR_PAYMENT",readyAt:row.mobileVerifiedAt};
        financeHandoffStatus="READY_FOR_PAYMENT";
        await appendAudit(record,{event:"PAYMENT_SHEET_FINANCE_ARCHIVE_READY",actorUid:actor.uid,signerId:row.signerId,at:row.mobileVerifiedAt,destinationOffice:row.paymentArchive.destinationOffice,destinationQueue:row.paymentArchive.destinationQueue,handoffStatus:financeHandoffStatus,signedHash:row.paymentArchive.sourceHash,archiveHash:row.paymentArchive.hash});
      }
      await saveRecord(record);
      return {ok:true,mobileNumberVerified:true,mobileVerifiedByUid:row.mobileVerifiedByUid,mobileVerifiedAt:row.mobileVerifiedAt,financeHandoffStatus};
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
      if(isStructuredPaymentSheet(record))throw fail("A structured Payment Sheet ends at AUTHORISED or REJECTED and does not record payment execution or a PAID state.",409,"PAYMENT_SHEET_NO_PAYMENT_EXECUTION");
      const financeAccess=await resolveFinanceAccess(actor,record.designatedFinanceOffice);assertFinanceTestScope(record,financeAccess);const designatedFinance=financeAccess.authorized===true;
      if(String(actor?.uid||"")!==record.requesterUid&&!designatedFinance)throw fail("Only the payer or the designated Finance office may mark payment.",403,"PAYMENT_MARK_PAID_FORBIDDEN");
      const index=record.signers.findIndex(row=>row.signerId===String(signerId));
      if(index<0)throw fail("Signer row not found.",404);
      const existing=record.signers[index],key=clean(idempotencyKey);
      if(existing.status==="PAID"){
        if(key&&key===String(existing.paymentIdempotencyKey||""))return {ok:true,idempotent:true,status:"PAID",paidAt:existing.paidAt};
        throw fail("This signer payment has already been marked paid.",409,"PAYMENT_ALREADY_MARKED_PAID");
      }
      record.signers[index]=markPaymentRowPaid(existing,{actorUid:actor.uid,idempotencyKey:key,now:now()});
      record.status=record.signers.every(row=>row.status==="PAID")?"PAID":record.signers.every(row=>["SIGNED","PAID"].includes(row.status))?"SIGNED":"IN_PROGRESS";
      await appendAudit(record,{event:"PAYMENT_MARKED_PAID",actorUid:String(actor.uid),signerId:String(signerId),at:record.signers[index].paidAt,idempotencyKey:key});
      await saveRecord(record);
      return {ok:true,status:"PAID",paidAt:record.signers[index].paidAt};
    },
    async financeTasks({actor}) {
      const financeAccess=await resolveFinanceAccess(actor,"Finance");
      if(!financeAccess.authorized)throw fail("Finance payment-sheet inbox access is restricted to active registered Finance personnel.",403,"PAYMENT_FINANCE_ACCESS_FORBIDDEN");
      const records=await meta.list("paymentSheets");
      const tasks=[];
      for(const record of (Array.isArray(records)?records:[]).filter(item=>item?.documentType==="PAYMENT_SHEET"&&item?.designatedFinanceOffice==="Finance"&&isStructuredPaymentSheet(item)&&Array.isArray(item.signers)&&(!financeAccess.testAccount||String(item.dataMode||item.recordOrigin||"").toUpperCase()==="TRIAL"))) {
        const candidateRows=record.signers.filter(row=>row.status==="AUTHORISED"&&row.confirmed===true&&row.flagged!==true);
        if(!candidateRows.length)continue;
        const total=(rows)=>rows.reduce((sum,row)=>sum+(Number.isFinite(Number(row.amount))?Number(row.amount):0),0);
        const identityCheck=await verifyFinanceIdentityReferences(record);
        if(!identityCheck.complete){
          tasks.push({
            id:record.id,title:record.title,period:record.period,status:record.status,createdAt:record.createdAt||null,
            currency:record.currency||"TZS",authorisedRows:candidateRows.length,readyRows:0,awaitingMobileVerificationRows:0,
            blockedIdentityReferenceRows:candidateRows.length,totalAuthorisedAmount:total(candidateRows),totalReadyAmount:0,
            identityReferenceComplete:false,identityReferenceBlockReason:identityCheck.reason,
            financeHandoffStatus:"BLOCKED_IDENTITY_REFERENCE",handoffStatus:"BLOCKED_IDENTITY_REFERENCE",
            destinationOffice:"Finance",destinationQueue:"AUTHORISED_PAYMENT_SHEETS"
          });
          continue;
        }
        const authorisedRows=[],readyRows=[];
        let modified=false,awaitingMobileVerificationRows=0;
        for(const row of candidateRows){
          const verification=await verifyFinanceArchive(record,row);
          if(!verification.eligible)continue;
          if(verification.modified)modified=true;
          authorisedRows.push(row);
          if(verification.ready)readyRows.push(row);else awaitingMobileVerificationRows++;
        }
        if(modified)await saveRecord(record);
        if(!authorisedRows.length)continue;
        const handoffStatus=readyRows.length&&awaitingMobileVerificationRows?"PARTIALLY_READY":readyRows.length?"READY_FOR_PAYMENT":"AWAITING_MOBILE_VERIFICATION";
        tasks.push({
          id:record.id,title:record.title,period:record.period,status:record.status,createdAt:record.createdAt||null,
          currency:record.currency||"TZS",authorisedRows:authorisedRows.length,readyRows:readyRows.length,
          awaitingMobileVerificationRows,blockedIdentityReferenceRows:0,identityReferenceComplete:true,
          totalAuthorisedAmount:total(authorisedRows),totalReadyAmount:total(readyRows),
          financeHandoffStatus:handoffStatus,handoffStatus,destinationOffice:"Finance",destinationQueue:"AUTHORISED_PAYMENT_SHEETS",archivedRows:authorisedRows.map(row=>({signerId:String(row.signerId),signedAt:row.signedAt||row.authorisation?.decidedAt||null,archiveHash:String(row.paymentArchive?.hash||""),financeHandoffStatus:String(row.paymentArchive?.handoffStatus||handoffStatus),ready:row.paymentArchive?.handoffStatus==="READY_FOR_PAYMENT"}))
        });
      }
      return tasks.slice(0,100);
    },
    async financeArchivePdf({id,signerId,actor,oversightRole=null}) {
      const record=await getRecord(id);
      const financeAccess=await resolveFinanceAccess(actor,record.designatedFinanceOffice);assertFinanceTestScope(record,financeAccess);
      const oversightAuthorized=["Executive Director","Director Internal Oversight"].includes(String(oversightRole||""));
      if(financeAccess.authorized!==true&&oversightAuthorized!==true)throw fail("Payment archive access requires designated Finance authority or current Executive Director/Director of Internal Oversight read-only authority.",403,"PAYMENT_FINANCE_ACCESS_FORBIDDEN");
      if(!isStructuredPaymentSheet(record))throw fail("Only structured, confidential Payment Sheet archive copies are available through this route.",409,"PAYMENT_FINANCE_ARCHIVE_UNAVAILABLE");
      const row=(record.signers||[]).find(item=>String(item.signerId)===String(signerId));
      if(!row)throw fail("The authorised Payment Sheet archive row was not found.",404,"PAYMENT_FINANCE_ARCHIVE_ROW_NOT_FOUND");
      const verification=await verifyFinanceArchive(record,row);
      if(!verification.eligible)throw fail("The signed row is not eligible for Finance archive retrieval.",409,"PAYMENT_FINANCE_ARCHIVE_NOT_ELIGIBLE");
      if(verification.modified)await saveRecord(record);
      const bytes=await privateGet(row.paymentArchive.storageId);
      const hash=await sha256Hex(bytes);
      if(hash!==String(row.paymentArchive.hash||"").toLowerCase())throw fail("The Finance archive PDF failed its final SHA-256 check.",409,"PAYMENT_FINANCE_ARCHIVE_INTEGRITY_FAILED");
      if(bytes.length<5||String.fromCharCode(...bytes.subarray(0,5))!=="%PDF-")throw fail("The Finance archive object is not a valid PDF.",409,"PAYMENT_FINANCE_ARCHIVE_INVALID_PDF");
      await appendReadAudit(record,{event:"PAYMENT_FINANCE_ARCHIVE_PDF_READ",actorOffice:oversightAuthorized?oversightRole:record.designatedFinanceOffice,actorUid:actor?.uid,capacity:oversightAuthorized?oversightRole:"DESIGNATED_FINANCE_OFFICE",signerId:String(row.signerId),archiveHash:hash,sourceHash:String(row.signedHash||"").toLowerCase()});
      return {bytes,hash,signerId:String(row.signerId)};
    },
    async financePdf({id,actor}) {
      const record=await getRecord(id);
      const financeAccess=await resolveFinanceAccess(actor,record.designatedFinanceOffice);assertFinanceTestScope(record,financeAccess);
      if(financeAccess.authorized!==true)throw fail("Finance payment PDF access is restricted to the designated Finance office for this sheet.",403,"PAYMENT_FINANCE_ACCESS_FORBIDDEN");
      if(isStructuredPaymentSheet(record)){
        const identityCheck=await verifyFinanceIdentityReferences(record);
        if(!identityCheck.complete)throw fail("Finance payment is blocked until requester and authoriser names, official titles and saved signature references are complete and verified.",409,"PAYMENT_FINANCE_IDENTITY_REFERENCE_REQUIRED");
      }
      const rows=[];
      let modified=false;
      for(const row of record.signers||[]) {
        if(isStructuredPaymentSheet(record)){
          const verification=await verifyFinanceArchive(record,row);
          if(verification.modified)modified=true;
          if(!verification.eligible||!verification.ready)continue;
        }else if((row.authorisation?row.status!=="AUTHORISED":!["SIGNED","PAID"].includes(row.status))||row.confirmed!==true||row.flagged===true||(row.paymentMethod==="mobile_money"&&row.mobileNumberVerified!==true))continue;
        const particulars=row.particularsCiphertext?await decryptPaymentParticulars(row.particularsCiphertext,{secret:secret(),envelopeId:id,signerId:row.signerId}):{};
        rows.push({...row,particulars});
      }
      if(modified)await saveRecord(record);
      if(isStructuredPaymentSheet(record)&&!rows.length)throw fail("No Gateway-verified Payment Sheet rows are currently ready for Finance payment implementation.",409,"PAYMENT_FINANCE_NO_READY_ROWS");
      const financeDocument=await createFinancePaymentPdf({record,rows});
      let bytes=financeDocument;
      if(isStructuredPaymentSheet(record)){
        const financePdf=await PDFDocument.load(financeDocument,{updateMetadata:false});
        await appendPaymentIdentityReferencePages(financePdf,record);
        stripPaymentPdfMetadata(financePdf);
        bytes=new Uint8Array(await financePdf.save({useObjectStreams:false,updateMetadata:false}));
      }
      const hash=await sha256Hex(bytes);
      await appendReadAudit(record,{event:"PAYMENT_FINANCE_PDF_READ",actorOffice:record.designatedFinanceOffice,actorUid:actor?.uid,capacity:"DESIGNATED_FINANCE_OFFICE",rowCount:rows.length,hash,identityReferenceIncluded:isStructuredPaymentSheet(record),financeHandoffStatus:"READY_FOR_PAYMENT"});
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

const selectedAuthorityKey=value=>String(value||"").trim().toLowerCase().replace(/[._-]+/g," ").replace(/\s+/g," ").trim();
/**
 * Bind Payment Sheet office capabilities to the current UID-owned selected
 * authority session, then re-verify that exact role against the Employee Register.
 */
export function createPaymentSheetSelectedAuthorityVerifier({readSession,verifyAuthority}={}){
  if(typeof readSession!=="function"||typeof verifyAuthority!=="function")throw new Error("Selected Payment Sheet authority requires an access-session reader and UID-bound Employee Register verifier.");
  return async function verifySelectedPaymentSheetAuthority({user,request,allowedRoles=null}={}){
    const uid=String(user?.uid||"").trim();
    if(!uid)throw fail("An authenticated Firebase UID is required.",401,"AUTH_REQUIRED");
    const sessionId=String(request?.headers?.get?.("x-irpa-access-session")||"").trim();
    if(!sessionId)throw fail("Select your Payment Sheet access authority in the IRPA workspace before continuing.",403,"ACCESS_AUTHORITY_REQUIRED");
    const session=await readSession(uid,sessionId);
    if(!session||String(session.uid||"")!==uid||String(session.sessionId||"")!==sessionId||!String(session.authorityRole||"").trim())throw fail("The selected access-authority session is missing, expired or belongs to another Firebase account.",403,"ACCESS_AUTHORITY_REQUIRED");
    const selectedRole=String(session.authorityRole||"").trim();
    if(Array.isArray(allowedRoles)&&!allowedRoles.some(role=>selectedAuthorityKey(role)===selectedAuthorityKey(selectedRole)))throw fail("The selected access authority does not permit this Payment Sheet operation.",403,"ACCESS_AUTHORITY_MISMATCH");
    const authority=await verifyAuthority(user,selectedRole);
    if(authority?.verified!==true||authority?.current!==true||authority?.authoritySourceCollection!=="employees"||!String(authority?.authoritySourceRecordId||"").trim()||selectedAuthorityKey(authority?.authorityRole)!==selectedAuthorityKey(selectedRole))throw fail("The selected authority must match a current Employee Register appointment linked to this authenticated Firebase UID.",403,"PAYMENT_SHEET_SELECTED_EMPLOYEE_AUTHORITY_REQUIRED");
    return {session,authority};
  };
}

/** Ensure the selected Employee appointment is the actual ED office-holder/delegate capacity resolved for payment. */
export function assertPaymentSheetAuthoriserMatchesSelectedAuthority(session,authoriser){
  const selected=selectedAuthorityKey(session?.authorityRole);
  const required=authoriser?.capacity==="OFFICE_HOLDER"?"Executive Director":authoriser?.capacity==="DELEGATE"?authoriser?.appointmentTitle||"":"";
  if(!selected||!required||selected!==selectedAuthorityKey(required))throw fail("The selected Employee appointment does not match the Executive Director or current ED-delegation appointment required for Payment Sheet authorisation.",403,"ACCESS_AUTHORITY_MISMATCH");
  return authoriser;
}
