import { createPaymentSheetService } from "./paymentSheet.mjs";

const MAX_UPLOAD_BYTES=45*1024*1024;
const MAX_SOURCE_BYTES=10*1024*1024;
const MAX_PNG_TOTAL_BYTES=35*1024*1024;
const fail=(message,status=400,code="PAYMENT_SHEET_REQUEST_INVALID")=>Object.assign(new Error(message),{status,code});
const json=(data,status=200,headers={})=>Response.json(data,{status,headers});
function serviceFor(ctx){
 const meta={
  get:(collection,id)=>ctx.firestore.get(collection,id),
  create:(collection,id,record)=>ctx.firestore.create(collection,id,record),
  update:(collection,id,record)=>ctx.firestore.update(collection,id,record)
 };
 const storage={
  put:item=>ctx.storage.put(item),
  get:id=>ctx.storage.get("payment-sheets/",String(id)),
  delete:id=>ctx.storage.delete?.("payment-sheets/",String(id))
 };
 return createPaymentSheetService({meta,storage,env:{},now:()=>ctx.clock?.()||new Date()});
}
function isFile(value){return value&&typeof value.arrayBuffer==="function"&&typeof value.name==="string";}
export async function handlePaymentSheetRoute(request,ctx){
 const url=new URL(request.url),method=request.method,headers=ctx.corsHeaders?.(request)||{};
 const preparePath=url.pathname==="/api/payment-sheets/prepare";
 const copyMatch=url.pathname.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/signer-copy\/([A-Za-z0-9_-]{1,100})\.pdf$/);
 const previewMatch=url.pathname.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/requester-preview\/([A-Za-z0-9_-]{1,100})\.pdf$/);
 try{
  if(method==="POST"&&preparePath){
   const length=Number(request.headers.get("content-length")||0);
   if(length>MAX_UPLOAD_BYTES)throw fail("Payment-sheet upload exceeds the 45 MB limit.",413,"PAYMENT_SHEET_UPLOAD_TOO_LARGE");
   const user=await ctx.authenticate(request);
   if(!user?.uid)throw fail("Authentication is required.",401,"AUTH_REQUIRED");
   let form;try{form=await request.formData();}catch{throw fail("Payment-sheet upload must use multipart form data.");}
   let input;try{input=JSON.parse(String(form.get("manifest")||""));}catch{throw fail("Payment-sheet manifest is invalid.");}
   const source=form.get("source");
   if(!isFile(source)||!/\.pdf$/i.test(source.name)||source.type&&source.type!=="application/pdf")throw fail("The requester source must be a PDF.",422,"PAYMENT_SHEET_SOURCE_INVALID");
   const sourceBytes=new Uint8Array(await source.arrayBuffer());
   if(sourceBytes.length>MAX_SOURCE_BYTES)throw fail("The original source PDF exceeds the 10 MB limit.",413,"PAYMENT_SHEET_SOURCE_TOO_LARGE");
   const preparedPages=[];let pngBytes=0;
   for(const [name,value] of form.entries()){
    if(name==="manifest"||name==="source"||!isFile(value))continue;
    if(name.startsWith("copy:")||/\.pdf$/i.test(value.name)||value.type==="application/pdf")throw fail("Signer PDF uploads are prohibited. Upload one masked PNG per signer per page.",422,"PAYMENT_SHEET_SIGNER_PDF_FORBIDDEN");
    const match=name.match(/^page:([A-Za-z0-9_-]{1,100}):([1-9][0-9]{0,2})$/);
    if(!match||value.type!=="image/png"||!/\.png$/i.test(value.name))throw fail("Every signer page upload must be a PNG file with its signer and page identity.",422,"PAYMENT_SHEET_PAGE_NOT_PNG");
    const bytes=new Uint8Array(await value.arrayBuffer());
    if(!bytes.length||bytes.length>8*1024*1024)throw fail("Each signer PNG page must be no larger than 8 MB.",413,"PAYMENT_SHEET_PNG_TOO_LARGE");
    pngBytes+=bytes.length;
    if(pngBytes>MAX_PNG_TOTAL_BYTES||sourceBytes.length+pngBytes>MAX_UPLOAD_BYTES)throw fail("Payment-sheet PNG uploads exceed the aggregate upload limit.",413,"PAYMENT_SHEET_UPLOAD_TOO_LARGE");
    preparedPages.push({signerId:match[1],pageNumber:Number(match[2]),bytes});
   }
   if(!preparedPages.length)throw fail("No signer PNG pages were uploaded.",422,"PAYMENT_SHEET_SIGNER_PAGE_MISSING");
   const result=await serviceFor(ctx).prepareFromRequesterPngPages({input,sourceBytes,requester:user,preparedPages});
   return json({ok:true,...result},201,{"cache-control":"no-store",...headers});
  }
  if(method==="GET"&&(copyMatch||previewMatch)){
   const user=await ctx.authenticate(request);
   if(!user?.uid)throw fail("Authentication is required.",401,"AUTH_REQUIRED");
   const result=copyMatch
    ?await serviceFor(ctx).getSignerCopy({id:copyMatch[1],signerId:copyMatch[2],user})
    :await serviceFor(ctx).getRequesterPreview({id:previewMatch[1],signerId:previewMatch[2],user});
   return new Response(result.bytes,{status:200,headers:{"content-type":"application/pdf","content-disposition":'inline; filename="payment-sheet-preview.pdf"',"cache-control":"no-store, private","pragma":"no-cache","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox","x-document-sha256":result.hash,"x-original-document-sha256":result.originalHash,...headers}});
  }
  return null;
 }catch(error){
  const status=Number(error?.status)>=400&&Number(error.status)<600?Number(error.status):500;
  return json({ok:false,error:String(error?.message||"Payment Sheet request failed."),code:String(error?.code||"PAYMENT_SHEET_FAILURE")},status,{"cache-control":"no-store",...headers});
 }
}
